import {
	canonicalSha256,
	DomainHttpError,
} from '../../core/database/r09_batch1_store';
import type {AutonomousNlCreateInput} from './autonomous_nl_ai_execution_schema';

const FORBIDDEN_BOUNDARY_KEYWORDS = [
	'diffusion_training',
	'train_lora',
	'pytorch_finetune',
	'desktop_nle_timeline_override',
];

export function planAutonomousNlExecution(input: AutonomousNlCreateInput): {
	boundaryRuleVerified: true;
	executionMode: 'single_run' | 'r03_fanout_dag';
	hitlGateStatus: 'approved_540p' | 'awaiting_storyboard_review';
	sceneGraphHashSha256: string;
	auditSummary: string;
} {
	const lowered = input.naturalLanguageBrief.toLowerCase();
	for (const kw of FORBIDDEN_BOUNDARY_KEYWORDS) {
		if (lowered.includes(kw)) {
			throw new DomainHttpError(
				400,
				'REPO_BOUNDARY_VIOLATION',
				`R09 does not duplicate R17/R23 workloads: forbidden task "${kw}"`,
			);
		}
	}
	if (!input.r38AstSafetyPassed) {
		throw new DomainHttpError(
			403,
			'R38_AST_SAFETY_FAILED',
			'R38 AST safety and frame QA gate blocked autonomous execution',
		);
	}
	if (input.bulkVideoCount >= 100 && !input.storyboard540pApproved) {
		throw new DomainHttpError(
			409,
			'HITL_STORYBOARD_APPROVAL_REQUIRED',
			'Bulk runs >=100 videos require 540p storyboard HITL approval first',
		);
	}
	const executionMode: 'single_run' | 'r03_fanout_dag' =
		input.bulkVideoCount >= 10 ? 'r03_fanout_dag' : 'single_run';
	const hitlGateStatus: 'approved_540p' | 'awaiting_storyboard_review' =
		input.storyboard540pApproved
			? 'approved_540p'
			: 'awaiting_storyboard_review';
	const sceneGraphHashSha256 = canonicalSha256({
		naturalLanguageBrief: input.naturalLanguageBrief,
		mcpToolCalls: input.mcpToolCalls,
		targetWorkflow: input.targetWorkflow,
		bulkVideoCount: input.bulkVideoCount,
		rollbackCompSha: input.rollbackCompSha,
		executionMode,
	});
	return {
		boundaryRuleVerified: true,
		executionMode,
		hitlGateStatus,
		sceneGraphHashSha256,
		auditSummary: `${input.targetWorkflow} (${executionMode}, ${input.bulkVideoCount} video(s), rollback ${input.rollbackCompSha.slice(0, 7)})`,
	};
}
