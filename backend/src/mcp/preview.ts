import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import type { SlideMetadata } from '../core/model.js';
import { ProjectError } from '../core/errors.js';

const require = createRequire(import.meta.url);
const MAX_PDF_BYTES = 32 * 1024 * 1024;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_WIDTH = 1_600;
const MAX_HEIGHT = 1_200;
const PDF_RENDER_TIMEOUT_MS = 10_000;
const PROCESS_TIMEOUT_MS = 15_000;

export interface PreviewFrame {
  data: string;
  mimeType: 'image/png';
  timestamp: number | null;
  width: number;
  height: number;
}

export async function renderTextPreview(pdfBytes: Uint8Array, pageNumber: number): Promise<PreviewFrame> {
  if (pdfBytes.byteLength > MAX_PDF_BYTES) {
    throw new ProjectError('PREVIEW_LIMIT', 'The built PDF exceeds the 32 MB preview limit.');
  }

  const loadingTask = await import('pdfjs-dist/legacy/build/pdf.mjs')
    .then(({ getDocument }) => getDocument({
      data: Uint8Array.from(pdfBytes),
      standardFontDataUrl: `${join(
        dirname(dirname(dirname(require.resolve('pdfjs-dist/legacy/build/pdf.mjs')))),
        'standard_fonts',
      ).replaceAll('\\', '/')}/`,
      stopAtErrors: true,
      useSystemFonts: false,
    }));
  try {
      const document = await withTimeout(
        loadingTask.promise,
        PDF_RENDER_TIMEOUT_MS,
        'PDF loading exceeded the 10 second preview timeout.',
      );
    if (pageNumber > document.numPages) {
      throw new ProjectError('INVALID_REQUEST', `Page ${pageNumber} does not exist; the PDF has ${document.numPages} page(s).`);
    }
      const page = await withTimeout(
        document.getPage(pageNumber),
        PDF_RENDER_TIMEOUT_MS,
        'PDF page loading exceeded the 10 second preview timeout.',
      );
    const original = page.getViewport({ scale: 1 });
    const scale = Math.min(2, MAX_WIDTH / original.width, MAX_HEIGHT / original.height);
    const viewport = page.getViewport({ scale });
    const width = Math.max(1, Math.ceil(viewport.width));
    const height = Math.max(1, Math.ceil(viewport.height));
    if (width * height > 2_000_000) {
      throw new ProjectError('PREVIEW_LIMIT', 'The rendered page would exceed the 2 megapixel preview limit.');
    }

    const pdfRequire = createRequire(require.resolve('pdfjs-dist/package.json'));
    const { createCanvas } = pdfRequire('@napi-rs/canvas') as typeof import('@napi-rs/canvas');
    const canvas = createCanvas(width, height);
    const renderTask = page.render({
      canvas: canvas as unknown as HTMLCanvasElement,
      canvasContext: canvas.getContext('2d') as unknown as CanvasRenderingContext2D,
      viewport,
    });
    await withTimeout(
      renderTask.promise,
      PDF_RENDER_TIMEOUT_MS,
      'PDF rendering exceeded the 10 second preview timeout.',
      () => renderTask.cancel(),
    );
    const png = canvas.toBuffer('image/png');
    if (png.byteLength > MAX_IMAGE_BYTES) {
      throw new ProjectError('PREVIEW_LIMIT', 'The rendered page exceeds the 8 MB image limit.');
    }
    return {
      data: png.toString('base64'),
      mimeType: 'image/png',
      timestamp: null,
      width,
      height,
    };
  } catch (error) {
    if (error instanceof ProjectError) throw error;
    throw new ProjectError(
      'PREVIEW_FAILED',
      `The built PDF could not be rendered: ${error instanceof Error ? error.message : 'unknown PDF error'}`,
      { cause: error },
    );
  } finally {
    await loadingTask.destroy();
  }
}

export async function renderVideoPreview(
  videoPath: string,
  ffmpegPath: string | null,
  frameCount: number,
): Promise<PreviewFrame[]> {
  if (!ffmpegPath) {
    throw new ProjectError('PREVIEW_UNAVAILABLE', 'FFmpeg is unavailable; video previews cannot be rendered.');
  }

  const probe = await runFfmpeg(ffmpegPath, [
    '-hide_banner',
    '-i',
    videoPath,
    '-frames:v',
    '1',
    '-f',
    'null',
    '-',
  ], 64 * 1024);
  const duration = parseDuration(probe.stderr);
  if (duration === null || duration <= 0) {
    throw new ProjectError('PREVIEW_FAILED', 'FFmpeg could not determine the built video duration.');
  }

  const fractions = frameCount === 1
    ? [0.5]
    : frameCount === 2
      ? [0, 0.9]
      : [0, 0.5, 0.9];
  const frames: PreviewFrame[] = [];
  for (const fraction of fractions) {
    const timestamp = Math.max(0, duration * fraction);
    const rendered = await runFfmpeg(ffmpegPath, [
      '-hide_banner',
      '-loglevel',
      'error',
      '-i',
      videoPath,
      '-ss',
      timestamp.toFixed(3),
      '-frames:v',
      '1',
      '-vf',
      `scale=${MAX_WIDTH}:${MAX_HEIGHT}:force_original_aspect_ratio=decrease:force_divisible_by=2`,
      '-f',
      'image2pipe',
      '-vcodec',
      'png',
      'pipe:1',
    ], MAX_IMAGE_BYTES);
    const image = rendered.stdout;
    const { width, height } = pngDimensions(image);
    frames.push({
      data: image.toString('base64'),
      mimeType: 'image/png',
      timestamp: Number(timestamp.toFixed(3)),
      width,
      height,
    });
  }
  return frames;
}

export function previewSummary(slide: SlideMetadata, pageNumber: number, frameCount: number): string {
  if (slide.type === 'text') return `Rendered page ${pageNumber} of slide ${slide.id}.`;
  if (slide.type === 'interactive') return `Rendered interactive slide ${slide.id}.`;
  return `Rendered ${frameCount} representative frame(s) of slide ${slide.id}.`;
}

function parseDuration(stderr: string): number | null {
  const match = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr);
  if (!match) return null;
  return Number(match[1]) * 3_600 + Number(match[2]) * 60 + Number(match[3]);
}

function withTimeout<T>(
  operation: Promise<T>,
  timeoutMs: number,
  message: string,
  onTimeout?: () => void,
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  return Promise.race([
    operation,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        onTimeout?.();
        reject(new ProjectError('PREVIEW_FAILED', message));
      }, timeoutMs);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function pngDimensions(png: Buffer): { width: number; height: number } {
  if (
    png.length < 24 ||
    !png.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  ) {
    throw new ProjectError('PREVIEW_FAILED', 'FFmpeg returned an invalid PNG preview frame.');
  }
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  if (!width || !height || width > MAX_WIDTH || height > MAX_HEIGHT) {
    throw new ProjectError('PREVIEW_LIMIT', 'The video frame dimensions exceed the preview limit.');
  }
  return { width, height };
}

function runFfmpeg(
  executable: string,
  args: string[],
  outputLimit: number,
): Promise<{ stdout: Buffer; stderr: string }> {
  return new Promise((resolve, reject) => {
    let child: ChildProcess;
    try {
      child = spawn(executable, args, {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      reject(new ProjectError('PREVIEW_FAILED', 'FFmpeg could not be started.', { cause: error }));
      return;
    }

    const output: Buffer[] = [];
    let outputBytes = 0;
    let stderr = '';
    let timedOut = false;
    let tooLarge = false;
    child.stdout?.on('data', (chunk: Buffer) => {
      outputBytes += chunk.byteLength;
      if (outputBytes > outputLimit) {
        tooLarge = true;
        child.kill();
      } else {
        output.push(Buffer.from(chunk));
      }
    });
    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => {
      stderr = `${stderr}${chunk}`.slice(-64 * 1024);
    });
    child.once('error', (error) => {
      clearTimeout(timeout);
      reject(new ProjectError('PREVIEW_FAILED', 'FFmpeg could not be started.', { cause: error }));
    });
    const timeout = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, PROCESS_TIMEOUT_MS);
    timeout.unref();
    child.once('close', (code, signal) => {
      clearTimeout(timeout);
      if (tooLarge) {
        reject(new ProjectError('PREVIEW_LIMIT', 'FFmpeg output exceeded the 8 MB preview limit.'));
      } else if (timedOut) {
        reject(new ProjectError('PREVIEW_FAILED', 'FFmpeg exceeded the 15 second preview timeout.'));
      } else if (code !== 0) {
        reject(new ProjectError(
          'PREVIEW_FAILED',
          `FFmpeg could not render the built video${code === null ? ` (${signal ?? 'no status'})` : ` (exit ${code})`}.`,
        ));
      } else {
        resolve({ stdout: Buffer.concat(output, outputBytes), stderr });
      }
    });
  });
}
