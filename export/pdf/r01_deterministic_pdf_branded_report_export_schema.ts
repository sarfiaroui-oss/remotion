import {z} from 'zod';

export const R09F24_EVENT_TYPE =
	'com.atelier.r09.r01_deterministic_pdf_branded_report_export.v1';

export const PdfProfileSchema = z.enum(['PDF_A_1B', 'PDF_A_2B', 'PDF_UA']);

export const PdfExportStatusSchema = z.enum(['RENDERED', 'ARCHIVED', 'FAILED']);

export const PdfReportSectionSchema = z.object({
	heading: z.string().min(1).max(120),
	bodyMarkdown: z.string().min(1).max(8000),
});

export const CreatePdfExportInputSchema = z.object({
	reportTitle: z.string().min(1).max(160),
	pdfProfile: PdfProfileSchema.default('PDF_A_2B'),
	brandPrimaryHex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
	brandLogoUrl: z.string().nullable().optional(),
	sections: z.array(PdfReportSectionSchema).min(1).max(30),
	simulateRendererOutage: z.boolean().optional(),
});

export const UpdatePdfExportInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	status: PdfExportStatusSchema.optional(),
});

export type PdfProfile = z.infer<typeof PdfProfileSchema>;
export type PdfExportStatus = z.infer<typeof PdfExportStatusSchema>;
export type PdfReportSection = z.infer<typeof PdfReportSectionSchema>;
export type CreatePdfExportInput = z.infer<typeof CreatePdfExportInputSchema>;
export type UpdatePdfExportInput = z.infer<typeof UpdatePdfExportInputSchema>;

export type PdfExportJobPayload = {
	reportTitle: string;
	pdfProfile: PdfProfile;
	brandPrimaryHex: string;
	brandLogoUrl: string | null;
	sections: PdfReportSection[];
	sectionCount: number;
	astDigestSha256: string;
	pdfArtifactSha256: string;
	degraded: boolean;
	fallbackMode: 'canonical_html_print_bundle' | null;
	circuitState: 'CLOSED' | 'OPEN' | 'HALF_OPEN';
	exportStatus: PdfExportStatus;
};
