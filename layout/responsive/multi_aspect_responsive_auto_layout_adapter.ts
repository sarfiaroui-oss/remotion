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
	AspectBreakpointInput,
	CreateResponsiveAutoLayoutInput,
	LayoutBoxInput,
	ResponsiveAutoLayoutPayload,
	SafeZoneMargins,
	SafeZoneRectPx,
	SolvedAspectLayout,
	SolvedBox,
	TargetAspectRatio,
} from './multi_aspect_responsive_auto_layout_schema';

const TABLE_NAME = 'remotion_responsive_autolayout_specs_f53' as const;
const AVERAGE_CHAR_WIDTH_FACTOR = 0.56;
const LINE_HEIGHT_FACTOR = 1.25;
const DEFAULT_MIN_FONT_PX = 12;
const DEFAULT_PREFERRED_FONT_PX = 32;
const DEFAULT_MAX_LINES = 3;
const DEFAULT_MEDIA_MIN_HEIGHT_PCT = 10;

const DEFAULT_ASPECT_DIMENSIONS: Record<
	TargetAspectRatio,
	{widthPx: number; heightPx: number; direction: 'vertical' | 'horizontal'}
> = {
	'16:9': {widthPx: 1920, heightPx: 1080, direction: 'vertical'},
	'9:16': {widthPx: 1080, heightPx: 1920, direction: 'vertical'},
	'1:1': {widthPx: 1080, heightPx: 1080, direction: 'vertical'},
	'4:5': {widthPx: 1080, heightPx: 1350, direction: 'vertical'},
	'21:9': {widthPx: 2560, heightPx: 1080, direction: 'horizontal'},
};

function round2(value: number): number {
	return Math.round(value * 100) / 100;
}

function estimateLines(
	charCount: number,
	fontPx: number,
	containerWidthPx: number,
): number {
	if (charCount <= 0) {
		return 1;
	}
	const charWidthPx = Math.max(1, fontPx * AVERAGE_CHAR_WIDTH_FACTOR);
	const charsPerLine = Math.max(1, Math.floor(containerWidthPx / charWidthPx));
	return Math.ceil(charCount / charsPerLine);
}

function buildSafeZoneRect(
	widthPx: number,
	heightPx: number,
	safeZone: SafeZoneMargins,
): SafeZoneRectPx {
	const xPx = round2((widthPx * safeZone.leftPct) / 100);
	const yPx = round2((heightPx * safeZone.topPct) / 100);
	const usableWidthPx = round2(
		widthPx - (widthPx * (safeZone.leftPct + safeZone.rightPct)) / 100,
	);
	const usableHeightPx = round2(
		heightPx - (heightPx * (safeZone.topPct + safeZone.bottomPct)) / 100,
	);
	return {xPx, yPx, widthPx: usableWidthPx, heightPx: usableHeightPx};
}

function buildSafeZoneCssVars(
	aspectRatio: TargetAspectRatio,
	safeZone: SafeZoneMargins,
	rect: SafeZoneRectPx,
): Record<string, string> {
	return {
		'--aspect-ratio': aspectRatio,
		'--safe-top': `${safeZone.topPct}%`,
		'--safe-right': `${safeZone.rightPct}%`,
		'--safe-bottom': `${safeZone.bottomPct}%`,
		'--safe-left': `${safeZone.leftPct}%`,
		'--safe-x': `${rect.xPx}px`,
		'--safe-y': `${rect.yPx}px`,
		'--safe-width': `${rect.widthPx}px`,
		'--safe-height': `${rect.heightPx}px`,
	};
}

function resolveTextBox(
	box: LayoutBoxInput,
	maxWidthPx: number,
	maxHeightPx: number,
): {fontPx: number; lineCount: number; heightPx: number} {
	const minFontPx = box.minFontPx ?? DEFAULT_MIN_FONT_PX;
	const preferredFontPx = Math.max(
		minFontPx,
		box.preferredFontPx ?? DEFAULT_PREFERRED_FONT_PX,
	);
	const maxLines = box.maxLines ?? DEFAULT_MAX_LINES;
	const charCount =
		box.textLength ?? (box.content !== undefined ? box.content.length : 24);

	let fontPx = preferredFontPx;
	let lineCount = estimateLines(charCount, fontPx, maxWidthPx);
	let heightPx = round2(lineCount * fontPx * LINE_HEIGHT_FACTOR);

	while (
		fontPx > minFontPx &&
		(lineCount > maxLines || heightPx > maxHeightPx)
	) {
		fontPx = Math.max(minFontPx, round2(fontPx - 1));
		lineCount = estimateLines(charCount, fontPx, maxWidthPx);
		heightPx = round2(lineCount * fontPx * LINE_HEIGHT_FACTOR);
	}

	return {fontPx, lineCount, heightPx};
}

function solveAspectLayout(
	aspectRatio: TargetAspectRatio,
	boxes: LayoutBoxInput[],
	defaultSafeZone: SafeZoneMargins,
	breakpoint: AspectBreakpointInput | undefined,
): SolvedAspectLayout {
	const defaults = DEFAULT_ASPECT_DIMENSIONS[aspectRatio];
	const widthPx = breakpoint?.widthPx ?? defaults.widthPx;
	const heightPx = breakpoint?.heightPx ?? defaults.heightPx;
	const direction = breakpoint?.direction ?? defaults.direction;
	const gapPx = breakpoint?.gapPx ?? 16;
	const safeZone = breakpoint?.safeZone ?? defaultSafeZone;
	const safeZoneRectPx = buildSafeZoneRect(widthPx, heightPx, safeZone);
	const cssVars = buildSafeZoneCssVars(aspectRatio, safeZone, safeZoneRectPx);

	const orderedBoxes = [...boxes].sort(
		(a, b) => b.priority - a.priority || a.id.localeCompare(b.id),
	);

	const totalGapPx = Math.max(0, (orderedBoxes.length - 1) * gapPx);
	const solvedBoxes: SolvedBox[] = [];

	if (direction === 'vertical') {
		const usableHeight = safeZoneRectPx.heightPx - totalGapPx;
		if (usableHeight <= 0) {
			throw new DomainHttpError(
				400,
				'UNSOLVABLE_LAYOUT_CONSTRAINT',
				`Aspect ${aspectRatio}: safe-zone height cannot accommodate ${orderedBoxes.length} boxes with gap ${gapPx}px`,
				{aspectRatio, usableHeight, boxCount: orderedBoxes.length},
			);
		}

		let cursorY = safeZoneRectPx.yPx;
		const evenSlotHeight = usableHeight / orderedBoxes.length;

		for (let i = 0; i < orderedBoxes.length; i += 1) {
			const box = orderedBoxes[i];
			const remainingBoxes = orderedBoxes.length - i;
			const remainingHeight =
				safeZoneRectPx.yPx +
				safeZoneRectPx.heightPx -
				cursorY -
				(remainingBoxes - 1) * gapPx;
			const boxWidthPx = round2(
				(safeZoneRectPx.widthPx * box.preferredWidthPct) / 100,
			);
			const targetSlotHeight = Math.max(
				1,
				Math.min(evenSlotHeight, remainingHeight),
			);

			if (box.kind === 'text') {
				const maxLines = box.maxLines ?? DEFAULT_MAX_LINES;
				const resolved = resolveTextBox(box, boxWidthPx, remainingHeight);
				const heightFits = resolved.heightPx <= remainingHeight;
				const linesFit = resolved.lineCount <= maxLines;

				if (!heightFits || !linesFit) {
					throw new DomainHttpError(
						400,
						'UNSOLVABLE_LAYOUT_CONSTRAINT',
						`Aspect ${aspectRatio}: text box '${box.id}' clips within safe zone even at minFontPx ${box.minFontPx ?? DEFAULT_MIN_FONT_PX}`,
						{
							aspectRatio,
							boxId: box.id,
							lineCount: resolved.lineCount,
							maxLines,
							requiredHeightPx: resolved.heightPx,
							availableHeightPx: round2(remainingHeight),
						},
					);
				}

				const boxHeightPx = round2(
					Math.min(
						remainingHeight,
						Math.max(
							resolved.heightPx,
							Math.min(targetSlotHeight, remainingHeight),
						),
					),
				);
				solvedBoxes.push({
					id: box.id,
					kind: box.kind,
					priority: box.priority,
					xPx: safeZoneRectPx.xPx,
					yPx: round2(cursorY),
					widthPx: boxWidthPx,
					heightPx: boxHeightPx,
					fontPx: resolved.fontPx,
					lineCount: resolved.lineCount,
					clipped: false,
					clippedReason: null,
				});
				cursorY += boxHeightPx + gapPx;
			} else {
				const minMediaHeightPx = round2(
					(safeZoneRectPx.heightPx *
						(box.minHeightPct ?? DEFAULT_MEDIA_MIN_HEIGHT_PCT)) /
						100,
				);
				if (minMediaHeightPx > remainingHeight) {
					throw new DomainHttpError(
						400,
						'UNSOLVABLE_LAYOUT_CONSTRAINT',
						`Aspect ${aspectRatio}: media box '${box.id}' exceeds remaining safe-zone height`,
						{
							aspectRatio,
							boxId: box.id,
							requiredHeightPx: minMediaHeightPx,
							availableHeightPx: round2(remainingHeight),
						},
					);
				}
				const boxHeightPx = round2(
					Math.max(
						minMediaHeightPx,
						Math.min(targetSlotHeight, remainingHeight),
					),
				);
				solvedBoxes.push({
					id: box.id,
					kind: box.kind,
					priority: box.priority,
					xPx: safeZoneRectPx.xPx,
					yPx: round2(cursorY),
					widthPx: boxWidthPx,
					heightPx: boxHeightPx,
					fontPx: null,
					lineCount: 0,
					clipped: false,
					clippedReason: null,
				});
				cursorY += boxHeightPx + gapPx;
			}
		}
	} else {
		const usableWidth = safeZoneRectPx.widthPx - totalGapPx;
		if (usableWidth <= 0) {
			throw new DomainHttpError(
				400,
				'UNSOLVABLE_LAYOUT_CONSTRAINT',
				`Aspect ${aspectRatio}: safe-zone width cannot accommodate ${orderedBoxes.length} horizontal boxes with gap ${gapPx}px`,
				{aspectRatio, usableWidth, boxCount: orderedBoxes.length},
			);
		}
		const slotWidthPx = round2(usableWidth / orderedBoxes.length);
		let cursorX = safeZoneRectPx.xPx;

		for (const box of orderedBoxes) {
			if (box.kind === 'text') {
				const maxLines = box.maxLines ?? DEFAULT_MAX_LINES;
				const resolved = resolveTextBox(
					box,
					slotWidthPx,
					safeZoneRectPx.heightPx,
				);
				if (
					resolved.lineCount > maxLines ||
					resolved.heightPx > safeZoneRectPx.heightPx
				) {
					throw new DomainHttpError(
						400,
						'UNSOLVABLE_LAYOUT_CONSTRAINT',
						`Aspect ${aspectRatio}: horizontal text box '${box.id}' clips within safe zone even at minFontPx ${box.minFontPx ?? DEFAULT_MIN_FONT_PX}`,
						{
							aspectRatio,
							boxId: box.id,
							lineCount: resolved.lineCount,
							maxLines,
							requiredHeightPx: resolved.heightPx,
							availableHeightPx: safeZoneRectPx.heightPx,
						},
					);
				}
				solvedBoxes.push({
					id: box.id,
					kind: box.kind,
					priority: box.priority,
					xPx: round2(cursorX),
					yPx: safeZoneRectPx.yPx,
					widthPx: slotWidthPx,
					heightPx: round2(
						Math.min(safeZoneRectPx.heightPx, resolved.heightPx),
					),
					fontPx: resolved.fontPx,
					lineCount: resolved.lineCount,
					clipped: false,
					clippedReason: null,
				});
			} else {
				solvedBoxes.push({
					id: box.id,
					kind: box.kind,
					priority: box.priority,
					xPx: round2(cursorX),
					yPx: safeZoneRectPx.yPx,
					widthPx: slotWidthPx,
					heightPx: safeZoneRectPx.heightPx,
					fontPx: null,
					lineCount: 0,
					clipped: false,
					clippedReason: null,
				});
			}
			cursorX += slotWidthPx + gapPx;
		}
	}

	const clippedBoxCount = solvedBoxes.filter((b) => b.clipped).length;
	return {
		aspectRatio,
		widthPx,
		heightPx,
		direction,
		gapPx,
		safeZone,
		safeZoneRectPx,
		cssVars,
		boxes: solvedBoxes,
		clippedBoxCount,
	};
}

export function solveResponsiveAutoLayout(
	input: CreateResponsiveAutoLayoutInput,
	signingSecret: string,
): ResponsiveAutoLayoutPayload {
	const breakpoints = input.breakpoints ?? [];
	const breakpointMap = new Map<TargetAspectRatio, AspectBreakpointInput>();
	for (const bp of breakpoints) {
		breakpointMap.set(bp.aspectRatio, bp);
	}

	const solvedLayouts = input.targetAspects.map((ratio) =>
		solveAspectLayout(
			ratio,
			input.boxes,
			input.defaultSafeZone,
			breakpointMap.get(ratio),
		),
	);
	const clippedBoxCount = solvedLayouts.reduce(
		(sum, layout) => sum + layout.clippedBoxCount,
		0,
	);

	const manifestBody = {
		compositionId: input.compositionId,
		title: input.title,
		targetAspects: input.targetAspects,
		defaultSafeZone: input.defaultSafeZone,
		boxes: input.boxes,
		breakpoints,
		solvedLayouts,
		clippedBoxCount,
		solverVersion: 'r09-f53-v1' as const,
	};
	const layoutManifestHash = canonicalSha256(manifestBody);
	const layoutManifestSignature = hmacSha256Sign(
		layoutManifestHash,
		signingSecret,
	);

	return {
		...manifestBody,
		layoutManifestHash,
		layoutManifestSignature,
	};
}

export class ResponsiveAutoLayoutAdapter {
	private readonly repo: R09Batch11EntityRepository<ResponsiveAutoLayoutPayload>;

	constructor(store: R09Batch11Database) {
		this.repo = new R09Batch11EntityRepository<ResponsiveAutoLayoutPayload>(
			store,
			TABLE_NAME,
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<ResponsiveAutoLayoutPayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<ResponsiveAutoLayoutPayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	getRawById(id: string): EntityRecord<ResponsiveAutoLayoutPayload> | null {
		return this.repo.getRawById(id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<ResponsiveAutoLayoutPayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: ResponsiveAutoLayoutPayload;
	}): EntityRecord<ResponsiveAutoLayoutPayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: ResponsiveAutoLayoutPayload;
	}): EntityRecord<ResponsiveAutoLayoutPayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(
		tenantId: string,
		id: string,
	): EntityRecord<ResponsiveAutoLayoutPayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
