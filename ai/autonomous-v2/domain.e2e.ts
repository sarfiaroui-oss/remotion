import {browserProof} from '../../core/platform/domain-browser';

await browserProof(
	'R09-F35',
	{R09_AGENT_LIMITS: '{"red":100}'},
	'PENDING_APPROVAL',
	null,
	async (page) => {
		await page.locator('#domainPreview canvas').waitFor();
		await page.getByRole('button', {name: 'Approve', exact: true}).click();
		await page
			.locator('#domainStatus')
			.filter({hasText: 'SELF_APPROVAL'})
			.waitFor();
	},
);
