import {
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	hmacSha256Sign,
} from '../../core/database/r09_batch1_store';
import {
	type R09Batch11Database,
	R09Batch11EntityRepository,
} from '../../core/database/r09_batch11_store';
import type {
	AxisScaleMode,
	ChartDataPoint,
	CreateSqlBiChartStoryInput,
	NarrationBeatCue,
	SqlBiChartStoryPayload,
} from './r37_sql_bi_animated_chart_storyteller_schema';

export const SQL_BI_CHART_STORIES_TABLE =
	'remotion_sql_bi_chart_stories_f55' as const;

const READ_ONLY_PREFIX_RE = /^(SELECT|WITH)\b/i;
const FORBIDDEN_SQL_KEYWORD_RE =
	/\b(DROP|DELETE|INSERT|UPDATE|ALTER|TRUNCATE|ATTACH|PRAGMA)\b/i;

function stripSqlComments(sql: string): string {
	return sql
		.replace(/\/\*[\s\S]*?\*\//g, ' ')
		.replace(/--[^\n\r]*/g, ' ')
		.trim();
}

export function validateReadOnlySql(rawSql: string): string {
	const cleaned = stripSqlComments(rawSql)
		.replace(/;+\s*$/, '')
		.trim();
	if (!cleaned) {
		throw new DomainHttpError(
			400,
			'INVALID_SQL_QUERY',
			'SQL query must not be empty',
		);
	}
	if (!READ_ONLY_PREFIX_RE.test(cleaned)) {
		throw new DomainHttpError(
			400,
			'NON_READ_ONLY_SQL',
			'SQL query must start with SELECT or WITH',
		);
	}
	if (cleaned.includes(';')) {
		throw new DomainHttpError(
			400,
			'MULTI_STATEMENT_SQL_FORBIDDEN',
			'Multiple SQL statements are not allowed in read-only BI queries',
		);
	}
	const forbiddenMatch = FORBIDDEN_SQL_KEYWORD_RE.exec(cleaned);
	if (forbiddenMatch) {
		throw new DomainHttpError(
			400,
			'FORBIDDEN_SQL_KEYWORD',
			`SQL query contains forbidden write or DDL keyword: ${forbiddenMatch[1].toUpperCase()}`,
		);
	}
	return cleaned;
}

export function enforceRowLevelAcl(
	rowLevelPolicyId: string,
	allowedRoles: readonly string[],
	requesterRole?: string,
): void {
	if (allowedRoles.length === 0) {
		throw new DomainHttpError(
			403,
			'BI_ACL_POLICY_EMPTY',
			`R22 row-level policy ${rowLevelPolicyId} must allow at least one role`,
		);
	}
	if (requesterRole !== undefined && !allowedRoles.includes(requesterRole)) {
		throw new DomainHttpError(
			403,
			'BI_ACL_DENIED',
			`Role "${requesterRole}" is not permitted by R22 row-level policy ${rowLevelPolicyId}`,
			{rowLevelPolicyId, requesterRole},
		);
	}
}

type AxisScaleAnalysis = {
	axisScaleMode: AxisScaleMode;
	outlierDetected: boolean;
	outlierIndices: number[];
	minPositiveValue: number | null;
	maxValue: number;
	positiveRangeRatio: number | null;
};

function computeQuantile(sorted: readonly number[], q: number): number {
	if (sorted.length === 0) {
		return 0;
	}
	const pos = (sorted.length - 1) * q;
	const base = Math.floor(pos);
	const rest = pos - base;
	const lower = sorted[base] ?? 0;
	const upper = sorted[base + 1] ?? lower;
	return lower + rest * (upper - lower);
}

export function analyzeAxisScale(
	dataPoints: readonly ChartDataPoint[],
): AxisScaleAnalysis {
	const values = dataPoints.map((d) => d.value);
	const maxValue = Math.max(...values);
	const positives = values.filter((v) => v > 0);
	const minPositiveValue = positives.length > 0 ? Math.min(...positives) : null;
	const positiveRangeRatio =
		minPositiveValue !== null && minPositiveValue > 0
			? Number((maxValue / minPositiveValue).toFixed(4))
			: null;

	const outlierIndices: number[] = [];
	if (values.length >= 4) {
		const sorted = [...values].sort((a, b) => a - b);
		const q1 = computeQuantile(sorted, 0.25);
		const q3 = computeQuantile(sorted, 0.75);
		const iqr = q3 - q1;
		if (iqr > 0) {
			const lowerFence = q1 - 1.5 * iqr;
			const upperFence = q3 + 1.5 * iqr;
			for (let i = 0; i < values.length; i += 1) {
				const v = values[i] ?? 0;
				if (v < lowerFence || v > upperFence) {
					outlierIndices.push(i);
				}
			}
		}
	}

	const ratioExceedsThreshold =
		positiveRangeRatio !== null && positiveRangeRatio > 50;
	const outlierDetected = outlierIndices.length > 0 || ratioExceedsThreshold;
	const axisScaleMode: AxisScaleMode = outlierDetected
		? 'log_clamped'
		: 'linear';

	return {
		axisScaleMode,
		outlierDetected,
		outlierIndices,
		minPositiveValue,
		maxValue,
		positiveRangeRatio,
	};
}

export function buildNarrationBeatCues(
	dataPoints: readonly ChartDataPoint[],
	outlierIndices: readonly number[],
	durationFrames: number,
): NarrationBeatCue[] {
	if (dataPoints.length === 0) {
		return [];
	}

	let minIdx = 0;
	let maxIdx = 0;
	for (let i = 1; i < dataPoints.length; i += 1) {
		if ((dataPoints[i]?.value ?? 0) < (dataPoints[minIdx]?.value ?? 0)) {
			minIdx = i;
		}
		if ((dataPoints[i]?.value ?? 0) > (dataPoints[maxIdx]?.value ?? 0)) {
			maxIdx = i;
		}
	}

	const outlierSet = new Set(outlierIndices);
	const highlightIndexSet = new Set<number>([
		0,
		minIdx,
		maxIdx,
		dataPoints.length - 1,
		...outlierIndices,
	]);
	const highlightIndices = [...highlightIndexSet].sort((a, b) => a - b);

	const beatCount = highlightIndices.length;
	const framesPerBeat = Math.max(1, Math.floor(durationFrames / beatCount));

	return highlightIndices.map((pointIdx, beatIndex) => {
		const point = dataPoints[pointIdx]!;
		const startFrame = beatIndex * framesPerBeat;
		const endFrame =
			beatIndex === beatCount - 1
				? durationFrames
				: Math.min(durationFrames, (beatIndex + 1) * framesPerBeat);
		const isOutlier = outlierSet.has(pointIdx);
		let roleDesc = 'milestone';
		if (pointIdx === maxIdx) {
			roleDesc = 'peak';
		} else if (pointIdx === minIdx) {
			roleDesc = 'low';
		} else if (pointIdx === 0) {
			roleDesc = 'opening';
		} else if (pointIdx === dataPoints.length - 1) {
			roleDesc = 'closing';
		}
		const outlierSuffix = isOutlier
			? ' (outlier detected; log-clamped axis applied)'
			: '';
		const narrationText = `${point.label} marks the ${roleDesc} at ${point.value} in series ${point.series}${outlierSuffix}.`;

		return {
			beatIndex,
			label: point.label,
			startFrame,
			endFrame,
			narrationText,
			value: point.value,
			isOutlier,
		};
	});
}

export function buildSqlBiChartStoryPayload(
	tenantId: string,
	input: CreateSqlBiChartStoryInput,
	signingSecret: string,
): {status: 'READY' | 'OUTLIER_CLAMPED'; payload: SqlBiChartStoryPayload} {
	const validatedSql = validateReadOnlySql(input.sqlQuery);
	enforceRowLevelAcl(
		input.rowLevelPolicyId,
		input.allowedRoles,
		input.requesterRole,
	);

	const scaleAnalysis = analyzeAxisScale(input.dataPoints);
	const narrationBeatCues = buildNarrationBeatCues(
		input.dataPoints,
		scaleAnalysis.outlierIndices,
		input.durationFrames,
	);
	const visxSpringSpec = {
		chartType: input.chartType,
		axisScaleMode: scaleAnalysis.axisScaleMode,
		stiffness: input.springStiffness,
		damping: input.springDamping,
		componentName: `VisxSpring${input.chartType[0]!.toUpperCase()}${input.chartType.slice(1)}Story`,
	};

	const canonicalManifest = {
		tenantId,
		title: input.title,
		sqlQuery: validatedSql,
		chartType: input.chartType,
		rowLevelPolicyId: input.rowLevelPolicyId,
		allowedRoles: [...input.allowedRoles],
		dataPoints: input.dataPoints,
		axisScaleMode: scaleAnalysis.axisScaleMode,
		outlierDetected: scaleAnalysis.outlierDetected,
		outlierIndices: scaleAnalysis.outlierIndices,
		narrationBeatCues,
		visxSpringSpec,
		fps: input.fps,
		durationFrames: input.durationFrames,
	};
	const storyManifestHash = canonicalSha256(canonicalManifest);
	const storyManifestSignature = hmacSha256Sign(
		storyManifestHash,
		signingSecret,
	);

	const status: 'READY' | 'OUTLIER_CLAMPED' =
		scaleAnalysis.axisScaleMode === 'log_clamped' ? 'OUTLIER_CLAMPED' : 'READY';

	return {
		status,
		payload: {
			title: input.title,
			sqlQuery: validatedSql,
			chartType: input.chartType,
			rowLevelPolicyId: input.rowLevelPolicyId,
			allowedRoles: [...input.allowedRoles],
			...(input.requesterRole !== undefined
				? {requesterRole: input.requesterRole}
				: {}),
			dataPoints: input.dataPoints,
			axisScaleMode: scaleAnalysis.axisScaleMode,
			outlierDetected: scaleAnalysis.outlierDetected,
			outlierIndices: scaleAnalysis.outlierIndices,
			minPositiveValue: scaleAnalysis.minPositiveValue,
			maxValue: scaleAnalysis.maxValue,
			positiveRangeRatio: scaleAnalysis.positiveRangeRatio,
			narrationBeatCues,
			visxSpringSpec,
			fps: input.fps,
			durationFrames: input.durationFrames,
			storyManifestHash,
			storyManifestSignature,
		},
	};
}

export class SqlBiChartStorytellerAdapter {
	private readonly repo: R09Batch11EntityRepository<SqlBiChartStoryPayload>;

	constructor(store: R09Batch11Database) {
		this.repo = new R09Batch11EntityRepository<SqlBiChartStoryPayload>(
			store,
			SQL_BI_CHART_STORIES_TABLE,
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<SqlBiChartStoryPayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getRawById(id: string): EntityRecord<SqlBiChartStoryPayload> | null {
		return this.repo.getRawById(id);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<SqlBiChartStoryPayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<SqlBiChartStoryPayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: SqlBiChartStoryPayload;
	}): EntityRecord<SqlBiChartStoryPayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: SqlBiChartStoryPayload;
	}): EntityRecord<SqlBiChartStoryPayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(
		tenantId: string,
		id: string,
	): EntityRecord<SqlBiChartStoryPayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
