import {z} from 'zod';
import {canonicalSha256} from '../../core/database/r09_batch1_store';
import {R09Batch7EntityRepository} from '../../core/database/r09_batch7_store';
import {claim, defineDomain, fail, operator} from '../../core/platform/domain';
import {review} from '../../core/platform/workflow-review';
import {
	preview,
	advance,
	compensate,
	offline,
} from './self_optimizing_autonomous_domain_agent_v2_adapter';
import {
	run,
	request,
	bind,
	sample,
	type Run,
} from './self_optimizing_autonomous_domain_agent_v2_schema';
import {bridgeConfig} from './workflow-bridge';
export default defineDomain<Run>({
	event: 'com.atelier.r09.self_optimizing_autonomous_domain_agent_v2.v1',
	repo: (s) =>
		new R09Batch7EntityRepository<Run>(s, 'remotion_autonomous_agent_runs_f35'),
	schema: run,
	create(c, raw) {
		const input = request.parse(raw);
		if (
			/diffusion_training|train_lora|pytorch_finetune|desktop_nle_timeline_override/i.test(
				input.goal,
			)
		)
			fail(400, 'BOUNDARY_VIOLATION');
		const payload: Run = {
			subject: c.actor,
			request: input,
			preview: preview(c, input.goal),
			spent: 0,
			reserved: 0,
			history: [],
			output: null,
			cursor: 0,
			digest: canonicalSha256(input),
			order: [],
			review: null,
			failure: null,
			degraded: false,
		};
		if (!input.planSteps) {
			// Bound evaluation to recent outcomes for this actor and tenant. Explicit
			// plans, transport errors and cancellations cannot vote on planner quality.
			const recent = c.store.db
				.query<
					{status: string; failure: string | null},
					[string, string, string]
				>(`SELECT status,json_extract(payload_json,'$.failure') AS failure
     FROM remotion_autonomous_agent_runs_f35
     WHERE tenant_id=? AND deleted_at IS NULL AND updated_at>=?
       AND status IN ('REJECTED','ROLLED_BACK','COMPLETED','HANDED_OFF')
       AND json_extract(payload_json,'$.subject')=?
       AND json_type(payload_json,'$.request.planSteps') IS NULL
       AND (status!='ROLLED_BACK' OR json_extract(payload_json,'$.failure')='QA_REGRESSION')
     ORDER BY updated_at DESC,id DESC LIMIT 6`)
				.all(c.tenant, new Date(Date.now() - 900000).toISOString(), c.actor);
			const regressions = recent.filter(
				(r) => r.status === 'REJECTED' || r.failure === 'QA_REGRESSION',
			).length;
			if (
				c.env.R09_PLANNER_URL &&
				regressions >= 3 &&
				regressions * 2 >= recent.length
			)
				return offline(payload, 'QUALITY_COOLDOWN');
			return c.env.R09_PLANNER_URL
				? {payload, status: 'PLANNING', lane: 'planner'}
				: offline(payload, 'LOCAL_PLAN');
		}
		return {
			payload: {...payload, ...bind(input.planSteps, c.actor, input)},
			status: 'PENDING_APPROVAL',
			lane: null,
		};
	},
	edit(c, row, raw) {
		operator(c);
		const p = row.payload;
		if (
			z.strictObject({decision: z.literal('cancel')}).safeParse(raw).success
		) {
			if (!['PENDING_APPROVAL', 'RUNNING', 'PLANNING'].includes(row.status))
				fail(409, 'TERMINAL');
			return compensate(p, 'CANCELLED');
		}
		if (
			row.status === 'HANDOFF_FAILED' &&
			p.handoff &&
			z.strictObject({decision: z.literal('retry')}).safeParse(raw).success
		) {
			if (bridgeConfig(c).route !== p.handoff.route)
				fail(409, 'BRIDGE_CONFIG_CHANGED');
			return {
				payload: {...p, failure: null},
				status: 'DISPATCHING',
				lane: 'outbox:' + p.handoff.route,
			};
		}
		if (row.status !== 'PENDING_APPROVAL') fail(409, 'REVIEW_CLOSED');
		const decision = review(c, p.subject, p.digest, raw);
		if (!decision.allowed)
			return {
				payload: {...p, review: decision},
				status: 'REJECTED',
				lane: null,
			};
		const handoff =
			p.request.bulkVideoCount > 1
				? {route: bridgeConfig(c).route, id: null}
				: null;
		const caps = z
			.record(z.string(), z.int().positive())
			.parse(JSON.parse(c.env.R09_AGENT_LIMITS ?? '{}'));
		const month = 'spend:' + new Date().toISOString().slice(0, 7);
		const used = c.store.db
			.query<{n: number}, string[]>(
				'SELECT coalesce(sum(serial),0) AS n FROM remotion_claims WHERE tenant=? AND feature=? AND purpose=?',
			)
			.get(c.tenant, c.feature, month)!.n;
		if (!Object.hasOwn(caps, c.tenant) || used + p.reserved > caps[c.tenant])
			fail(429, 'TENANT_CAP');
		claim(c, month, c.id, p.reserved);
		return {
			payload: {...p, review: decision, handoff},
			status: 'RUNNING',
			lane: c.id,
		};
	},
	archive(c, row) {
		if (
			[
				'PENDING_APPROVAL',
				'PLANNING',
				'RUNNING',
				'DISPATCHING',
				'HANDOFF_FAILED',
			].includes(row.status)
		)
			fail(409, 'ACTIVE_RUN');
	},
	perform: advance,
	exhausted: (r, reason) =>
		r.status === 'DISPATCHING'
			? {
					payload: {...r.payload, failure: reason},
					status: 'HANDOFF_FAILED',
					lane: null,
				}
			: r.status === 'PLANNING'
				? offline(r.payload, reason)
				: compensate(r.payload, reason),
	ui: {
		script: `previews['R09-F35']=async (record,root)=>{
 const p=record.payload;root.replaceChildren();
 const heading=document.createElement('h3');heading.textContent='Execution · '+p.spent+' of '+p.reserved+' cents';root.append(heading)
 if(p.failure){const issue=document.createElement('p');issue.textContent=p.failure;root.append(issue)}
 if(p.handoff){const info=document.createElement('p');info.textContent=p.handoff.id?'Outbox '+p.handoff.id+' · inspect delivery in R09-F13':'Batch of '+p.request.bulkVideoCount+' · '+record.status;root.append(info)}
 const timeline=document.createElement('ol')
 for(const step of p.order){const item=document.createElement('li'),entry=p.history.find(h=>h.id===step.id);item.textContent=step.action+' · '+(entry?(entry.compensated?'Rolled back':'Verified '+entry.sha.slice(0,12)):'Pending');timeline.append(item)}
 root.append(timeline)
 const canvas=document.createElement('canvas');canvas.width=960;canvas.height=540;canvas.style.maxWidth='100%';const g=canvas.getContext('2d');g.fillStyle='#111827';g.fillRect(0,0,960,540);g.fillStyle='#f8fafc';g.font='bold 36px sans-serif';g.fillText(p.request.goal,42,270,880);root.append(canvas)
 if(record.status==='COMPLETED'&&p.output){const button=document.createElement('button');button.textContent='Download result';button.onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([p.output],{type:'text/plain'}));a.download=record.id+'.txt';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)};root.append(button)}
 };`,
		browser: 'ai/autonomous-v2/domain.e2e.ts',
		sample,
		actions: {
			Approve: {decision: 'approve'},
			Reject: {decision: 'reject'},
			Cancel: {decision: 'cancel'},
			'Retry handoff': {decision: 'retry'},
		},
		description:
			'Review the 540p composition, dependency order and reserved cents as a second operator. Refresh to inspect each step and compensation.',
	},
});
