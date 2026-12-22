import {z} from 'zod';
import {
	stableSerialize,
	hmacSha256Verify,
} from '../../core/database/r09_batch1_store';
import {R09Batch3EntityRepository} from '../../core/database/r09_batch3_store';
import {claim, defineDomain, fail, operator} from '../../core/platform/domain';
import {
	deliver,
	destination,
} from './r03_cloudevents_durable_workflow_bridge_adapter';
import {
	bridge,
	CreateWorkflowBridgeInputSchema,
	sample,
	type Bridge,
} from './r03_cloudevents_durable_workflow_bridge_schema';
export default defineDomain<Bridge>({
	event: 'com.atelier.r09.r03_cloudevents_durable_workflow_bridge.v1',
	repo: (s) =>
		new R09Batch3EntityRepository<Bridge>(s, 'remotion_cloudevents_outbox_f13'),
	schema: bridge,
	create(c, raw) {
		const input = CreateWorkflowBridgeInputSchema.parse(raw);
		const d = destination(c, input.targetWebhookUrl);
		if (
			input.events.some((e) => e.sku) &&
			(!d.feedKey ||
				!hmacSha256Verify(
					stableSerialize([c.tenant, input]),
					c.headers.get('x-feed-signature') ?? '',
					d.feedKey,
				))
		)
			fail(403, 'INVALID_FEED_SIGNATURE');
		for (const e of input.events) {
			if (e.replyDomain && d.replyDomain !== e.replyDomain)
				fail(403, 'REPLY_DOMAIN_DENIED');
			claim(c, 'event', stableSerialize([e.source, e.eventKey]));
			if (e.sku)
				claim(c, 'sku', stableSerialize([e.source, e.sku.id]), e.sku.version);
		}
		return {
			payload: {
				input,
				actor: c.actor,
				time: new Date().toISOString(),
				receipts: [],
				error: null,
			},
			status: 'ENQUEUED',
			lane: d.url.href,
		};
	},
	edit(c, row, raw) {
		operator(c);
		const {action} = z
			.strictObject({action: z.enum(['replay', 'cancel'])})
			.parse(raw);
		if (action === 'replay' && row.status === 'DEAD_LETTER')
			return {
				payload: {...row.payload, error: null},
				status: 'ENQUEUED',
				lane: destination(c, row.payload.input.targetWebhookUrl).url.href,
			};
		if (action === 'cancel' && row.status === 'ENQUEUED')
			return {status: 'CANCELLED', payload: row.payload, lane: null};
		return fail(409, 'INVALID_TRANSITION');
	},
	archive(c, r) {
		if (r.status === 'ENQUEUED') fail(409, 'PENDING_DELIVERY');
	},
	perform: deliver,
	exhausted: (r, error) => ({
		payload: {...r.payload, error},
		status: 'DEAD_LETTER',
		lane: null,
	}),
	ui: {
		browser: 'integrations/n8n/domain.e2e.ts',
		description:
			'Enter a registered receiver and unique source keys. Refresh for HTTP receipts. Replay starts at the first unacknowledged event.',
		actions: {Replay: {action: 'replay'}, Cancel: {action: 'cancel'}},
		sample,
	},
});
