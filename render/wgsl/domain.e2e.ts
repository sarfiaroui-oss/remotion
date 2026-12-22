import assert from 'node:assert/strict';
import {browserProof} from '../../core/platform/domain-browser';
await browserProof('R09-F41', {}, 'VALIDATED', null, async (page) => {
	page.setDefaultTimeout(45000);
	const device = page.locator('#deviceStatus');
	const frame = page.locator('#shaderFrame');
	const gpu = async () => {
		await page.locator('#shaderFrame[data-backend]').waitFor();
		const status = await device.innerText();
		console.log('4K backend', status);
		assert.equal(await frame.getAttribute('data-backend'), 'WebGPU', status);
	};
	await gpu();
	await page.getByText('Compare pixels', {exact: true}).click();
	const report = await device.innerText();
	assert.equal(report, '0 differing pixels of 8294400');
	console.log(report);
	const [download] = await Promise.all([
		page.waitForEvent('download'),
		page.getByText('Export PNG', {exact: true}).click(),
	]);
	const bytes = await Bun.file(await download.path()).arrayBuffer();
	assert.equal(new DataView(bytes).getUint32(16), 3840);
	assert.equal(new DataView(bytes).getUint32(20), 2160);
	if (process.env.R09_EXPORT_FRAME)
		await Bun.write(process.env.R09_EXPORT_FRAME, bytes);
	await page.getByText('Release GPU', {exact: true}).click();
	await device.filter({hasText: 'Device lost'}).waitFor();
	assert.equal(await frame.getAttribute('data-backend'), 'CPU');
	await page.getByText('Retry GPU', {exact: true}).click();
	await gpu();
	await page.getByText('Next frame', {exact: true}).click();
	await page.locator('#domainStatus').filter({hasText: 'v2'}).waitFor();
	await gpu();
});
