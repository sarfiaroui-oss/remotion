import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {seedSqliteApiKey} from '../auth/remotion_auth_guard';
import {R09UnifiedDatabase} from '../database/r09_unified_store';
import {createFoundationHandler} from './server';

const dir = mkdtempSync(join(tmpdir(), 'studio-browser-'));
const db = new R09UnifiedDatabase(join(dir, 'browser.db'));
const key = randomUUID();
seedSqliteApiKey(db.db, {
	id: randomUUID(),
	raw_key: key,
	tenant_id: 'browser',
	actor_id: 'operator',
	roles: ['admin'],
	revoked_at: null,
	expires_at: null,
});
let handle: ReturnType<typeof createFoundationHandler>;
const server = Bun.serve({
	hostname: '127.0.0.1',
	port: 0,
	fetch: (request) => handle(request),
});
try {
	handle = createFoundationHandler(db, randomUUID(), server.url.origin);
	const browser = await chromium.launch({
		executablePath: process.env.CHROME_BIN,
		headless: true,
	});
	try {
		const page = await browser.newPage();
		const errors: string[] = [];
		page.on('pageerror', (e) => errors.push(e.message));
		await page.goto(new URL('/studio/r09#R09-F80', server.url).href);
		assert.equal(await page.inputValue('#featureSelect'), 'R09-F80');
		assert.equal(await page.locator('#featureSelect option').count(), 80);
		assert.equal(await page.locator('#batchSelect option').count(), 17);
		const click = async (id: string, status: number) => {
			const [res] = await Promise.all([
				page.waitForResponse((r) => r.url().includes('/api/v2/remotion/'), {
					timeout: 8000,
				}),
				page.click('#' + id),
			]);
			assert.equal(res.status(), status, id);
			assert.equal(res.headers()['cache-control'], 'no-store');
			await page.waitForFunction(
				() =>
					![...document.querySelectorAll('pre')].some(
						(p) => p.textContent === 'Loading…',
					),
			);
		};
		await click('btnList', 401);
		await page.fill('#apiKeyInput', key);
		await page.selectOption('#batchSelect', '16');
		await page.selectOption('#featureSelect', 'R09-F80');
		await click('btnList', 200);
		assert.match(await page.innerText('#entityOutput'), /No drafts/);
		await click('btnCreate', 201);
		assert.equal(await page.inputValue('#versionInput'), '1');
		await page.fill('#payloadInput', '{"title":"Frame <b>test</b>"}');
		await click('btnPatch', 200);
		await click('btnGet', 200);
		assert.match(await page.inputValue('#payloadInput'), /Frame <b>test/);
		assert.equal(await page.inputValue('#versionInput'), '2');
		await click('btnExecute', 200);
		await click('btnArtifacts', 200);
		assert.match(await page.innerText('#artifactOutput'), /execution_manifest/);
		assert.equal(await page.locator('#artifactOutput b').count(), 0);
		await click('btnVerify', 200);
		await click('btnRuns', 200);
		await click('btnUsage', 200);
		await click('btnAudit', 200);
		await click('btnDelete', 200);
		assert.equal(db.getTenantUsageSummary('browser').totalUnits, 1);
		assert.deepEqual(errors, []);
		console.log('Chromium Studio lifecycle passed');
	} finally {
		await browser.close();
	}
} finally {
	await server.stop(true);
	db.close();
	rmSync(dir, {recursive: true, force: true});
}

for (const feature of (await import('./feature_registry'))
	.R09_FEATURE_REGISTRY) {
	if (!feature.domain) continue;
	const proof = feature.domain().ui.browser;
	if (!proof || !/^([a-z0-9-]+\/){2}domain\.e2e\.ts$/.test(proof))
		throw Error('Missing domain browser proof ' + feature.featureId);
	const child = Bun.spawn([process.execPath, proof], {
		stdout: 'inherit',
		stderr: 'inherit',
	});
	assert.equal(await child.exited, 0, proof);
}
