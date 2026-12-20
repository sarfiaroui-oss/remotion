import {z} from 'zod';

export const R09F30_FEATURE_ID = 'R09-F30' as const;
export const R09F30_EVENT_TYPE =
	'com.atelier.r09.r34_neural_ocr_r43_attachment_ingestion.v1' as const;
export const R09F30_EVENT_SOURCE =
	'/remotion/ingest/ocr/r34_neural_ocr_r43_attachment_ingestion' as const;

export const OcrEngineSchema = z.enum([
	'tesseract_fast',
	'surya_layout',
	'minicpm_v_vision',
]);

export const OcrJobStatusSchema = z.enum(['EXTRACTED', 'VERIFIED', 'ARCHIVED']);

export const WordBoxSchema = z.object({
	text: z.string().min(1).max(120),
	x: z.number().min(0).max(1),
	y: z.number().min(0).max(1),
	width: z.number().min(0).max(1),
	height: z.number().min(0).max(1),
	confidence: z.number().min(0).max(1),
});

export const CreateOcrJobInputSchema = z.object({
	attachmentUrl: z.string().url(),
	pageCount: z.number().int().min(1).max(500),
	meanConfidence: z.number().min(0).max(1),
	wordBoxes: z.array(WordBoxSchema).min(1).max(200),
	tableRows: z.array(z.array(z.string())).max(50).optional(),
	simulateOcrOutage: z.boolean().optional(),
});

export const UpdateOcrJobInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	status: OcrJobStatusSchema.optional(),
});

export type OcrEngine = z.infer<typeof OcrEngineSchema>;
export type OcrJobStatus = z.infer<typeof OcrJobStatusSchema>;
export type WordBox = z.infer<typeof WordBoxSchema>;
export type CreateOcrJobInput = z.infer<typeof CreateOcrJobInputSchema>;
export type UpdateOcrJobInput = z.infer<typeof UpdateOcrJobInputSchema>;

export type OcrExtractionPayload = {
	attachmentUrl: string;
	pageCount: number;
	meanConfidence: number;
	selectedEngine: OcrEngine;
	wordBoxes: WordBox[];
	markdownTable: string | null;
	extractionDigestSha256: string;
	degraded: boolean;
	fallbackMode: 'cpu_tesseract_safe_fallback' | null;
	circuitState: 'CLOSED' | 'OPEN' | 'HALF_OPEN';
	verifiedAt: string | null;
	archivedAt: string | null;
};
