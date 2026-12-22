import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium, type Page} from 'playwright';
import {seedSqliteApiKey} from '../auth/remotion_auth_guard';
import {R09UnifiedDatabase} from '../database/r09_unified_store';
import {createFoundationHandler} from './server';
export async function browserProof(
	feature: string,
	env: Record<string, string>,
	expected: string,
	capability: string | null,
	inspect: ((page: Page) => Promise<void>) | null,
) {
	const dir = mkdtempSync(join(tmpdir(), 'r09-browser-')),
		db = new R09UnifiedDatabase(join(dir, 'r09.db')),
		key = randomUUID();
	seedSqliteApiKey(db.db, {
		id: randomUUID(),
		raw_key: key,
		tenant_id: 'red',
		actor_id: 'sam',
		roles: ['admin'],
		revoked_at: null,
		expires_at: null,
	});
	let handler: ReturnType<typeof createFoundationHandler>;
	const server = Bun.serve({
		hostname: '127.0.0.1',
		port: 0,
		fetch: (r) => handler(r),
	});
	try {
		handler = createFoundationHandler(db, randomUUID(), server.url.origin, env);
		const browser = await chromium.launch({
			headless: true,
			executablePath: process.env.CHROME_BIN,
			args: [
				'--enable-unsafe-webgpu',
				'--enable-features=Vulkan',
				'--use-angle=swiftshader',
			],
		});
		try {
			const page = await browser.newPage();
			page.setDefaultTimeout(15000);
			const errors: string[] = [];
			page.on('pageerror', (e) => errors.push(e.message));
			await page.goto(server.url.origin + '/studio/r09#' + feature);
			const status = page.locator('#domainStatus');
			const click = async (name: string, text: string) => {
				await page.click('#domain' + name);
				await status.filter({hasText: text}).waitFor();
			};
			await click('List', '401');
			await page.fill('#apiKeyInput', key);
			await click('List', 'No records');
			const body = await page.inputValue('#domainBody');
			await page.fill('#domainBody', '{');
			await page.click('#domainCreate');
			assert.ok(await status.textContent());
			await page.fill('#domainBody', body);
			if (capability) await page.fill('#domainCap', capability);
			await click('Create', expected);
			const record = await page.inputValue('#domainId');
			assert.match(record, /^[0-9a-f-]{36}$/);
			if (inspect) await inspect(page);
			await page.reload();
			await page.fill('#apiKeyInput', key);
			await click('List', '1 record');
			await page.selectOption('#domainRecords', record);
			await status.filter({hasText: expected}).waitFor();
			assert.ok((await page.innerText('#domainOutput')).includes(record));
			assert.equal(db.getTenantUsageSummary('red').totalUnits, 1);
			assert.deepEqual(errors, []);
			console.log(
				feature,
				'Chromium create, reload, inspect and recovery passed',
			);
		} finally {
			await browser.close();
		}
	} finally {
		await server.stop(true);
		db.close();
		rmSync(dir, {recursive: true, force: true});
	}
}
