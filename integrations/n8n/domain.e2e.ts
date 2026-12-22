import {randomUUID} from 'node:crypto';
import {browserProof} from '../../core/platform/domain-browser';
await browserProof(
	'R09-F13',
	{
		R09_WEBHOOKS: JSON.stringify([
			{
				url: 'https://example.com/hooks/ready',
				tenant: 'red',
				key: randomUUID(),
				kid: 'v2',
				replyDomain: null,
				feedKey: null,
			},
		]),
	},
	'ENQUEUED',
	null,
	null,
);
