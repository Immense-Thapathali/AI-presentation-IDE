import { z } from 'zod';
import { SLIDE_LAYOUTS } from '../engines/layouts.js';

export const emptySchema = z.object({});
export const slideIdSchema = z.object({ slideId: z.string().min(1) });
export const slideCreateSchema = z.object({
  type: z.enum(['text', 'video', 'interactive']),
  title: z.string().min(1),
  afterId: z.string().optional(),
  layout: z.enum(SLIDE_LAYOUTS).describe('Optional starter source for text slides only. Omit for a blank slide.').optional(),
  mediaPath: z.string().optional(),
  posterPath: z.string().optional(),
  sectionId: z.string().optional(),
  parameters: z.record(z.string(), z.unknown()).refine((value) => Object.keys(value).length <= 64).optional(),
});
export const slideUpdateSchema = z.object({
  slideId: z.string().min(1),
  title: z.string().optional(),
  notes: z.string().optional(),
  depth: z.enum(['core', 'deep-dive', 'appendix']).optional(),
  caption: z.string().optional(),
  sceneClass: z.string().optional(),
  autoplay: z.boolean().nullable().optional(),
  volume: z.number().min(0).max(1).optional(),
  parameters: z.record(z.string(), z.unknown()).refine((value) => Object.keys(value).length <= 64).optional(),
});
export const projectSettingsSchema = z.object({
  videoAutoplay: z.boolean(),
});
export const reorderSchema = z.object({
  ids: z.array(z.string().min(1)),
  sections: z.array(z.object({
    id: z.string().min(1),
    slides: z.array(z.string().min(1)),
  })).optional(),
});
export const sectionCreateSchema = z.object({ title: z.string().min(1).max(120) });
export const sectionUpdateSchema = z.object({
  sectionId: z.string().min(1),
  title: z.string().min(1).max(120).optional(),
  collapsed: z.boolean().optional(),
});
export const sectionOrderSchema = z.object({ ids: z.array(z.string().min(1)) });
export const sectionDeleteSchema = z.object({
  sectionId: z.string().min(1),
  confirm: z.boolean(),
});
export const deleteSchema = z.object({ slideId: z.string().min(1), confirm: z.boolean() });
export const markVerifiedSchema = z.object({
  slideId: z.string().min(1),
  verified: z.boolean(),
});
export const waitSchema = z.object({ waitSeconds: z.number().int().min(0).max(60).optional() });
export const buildSlideSchema = waitSchema.extend({ slideId: z.string().min(1), force: z.boolean().optional() });
export const buildAllSchema = waitSchema.extend({ force: z.boolean().optional() });
export const renderVideoSchema = waitSchema.extend({
  slideId: z.string().min(1),
  quality: z.enum(['low', 'high']),
});
export const fileReadSchema = z.object({ path: z.string().min(1) });
export const fileWriteSchema = z.object({
  path: z.string().min(1),
  content: z.string(),
  expectedHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
});
export const editFileSchema = z.object({
  path: z.string().min(1),
  expectedHash: z.string().regex(/^[a-f0-9]{64}$/),
  oldText: z.string().min(1).max(1024 * 1024),
  newText: z.string().max(1024 * 1024),
});
export const addAssetSchema = z.object({
  path: z.string().min(1),
  mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml', 'video/mp4', 'video/webm']),
  // Base64 of the 64 MB video limit; the handler applies the smaller image limit.
  contentBase64: z.string().min(1).max(89_478_488),
});
export const listCheckpointsSchema = z.object({
  limit: z.number().int().min(1).max(100).optional(),
});
export const restoreCheckpointSchema = z.object({
  checkpointId: z.string().regex(/^[0-9]{13}-[0-9a-f-]{36}$/),
  confirm: z.literal(true),
});
export const terminalRunSchema = z.object({
  command: z.string().min(1).max(10_000),
  cwd: z.string().min(1).max(512).optional(),
  timeoutMs: z.number().int().min(1_000).max(60_000).optional(),
});
export const listFilesSchema = z.object({
  depth: z.number().int().min(1).max(20).optional(),
  limit: z.number().int().min(1).max(10_000).optional(),
});
export const diagnosticsSchema = z.object({ slideId: z.string().optional() });
export const preflightDeckSchema = emptySchema;
export const renderPreviewSchema = z.object({
  slideId: z.string().min(1),
  page: z.number().int().min(1).max(100).optional(),
  frameCount: z.number().int().min(1).max(3).optional(),
  parameters: z.record(
    z.string(),
    z.union([z.number(), z.boolean(), z.string().max(128)]),
  ).superRefine((parameters, context) => {
    if (Object.keys(parameters).length > 64) {
      context.addIssue({
        code: 'custom',
        message: 'Interactive preview accepts at most 64 parameter values.',
      });
    }
  }).optional(),
});
export const jobIdSchema = z.object({ jobId: z.string().min(1) });

export const createDeckSchema = z.object({
  title: z.string().min(1).max(200),
  engine: z.enum(['beamer', 'typst']),
  latexCompiler: z.enum(['pdflatex', 'xelatex', 'lualatex']).optional(),
  author: z.string().max(200).optional(),
});
export const exportPdfSchema = z.object({
  depthFilter: z.enum(['full', 'core', 'skip-appendix']).optional(),
  videoSlides: z.enum(['skip', 'placeholder']).optional(),
  waitSeconds: z.number().int().min(0).max(60).optional(),
});
