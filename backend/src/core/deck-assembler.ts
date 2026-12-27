import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib';
import { ProjectError } from './errors.js';

// Default 16:9 Beamer frame (160 mm x 90 mm) used when no slide PDF sets the size.
const DEFAULT_PAGE: [number, number] = [453.54, 255.12];

export type DeckEntry =
  | { kind: 'pdf'; slideId: string; bytes: Uint8Array }
  | { kind: 'placeholder'; slideId: string; title: string; caption: string; poster: Uint8Array | null };

export interface AssembledDeck {
  bytes: Uint8Array;
  pageCount: number;
  slides: Array<{ slideId: string; firstPage: number; pageCount: number }>;
}

/**
 * Concatenates per-slide outputs. Every text slide PDF was compiled inside the
 * deck template, so the deck is page-for-page identical to single-slide builds.
 */
export async function assembleDeck(entries: DeckEntry[], title: string): Promise<AssembledDeck> {
  if (entries.length === 0) {
    throw new ProjectError('EXPORT_EMPTY', 'No slides match the selected export options.');
  }
  const deck = await PDFDocument.create();
  deck.setTitle(title);
  deck.setProducer('Paper OS Slides');
  const font = await deck.embedFont(StandardFonts.Helvetica);
  const bold = await deck.embedFont(StandardFonts.HelveticaBold);
  const slides: AssembledDeck['slides'] = [];
  let size: [number, number] | null = null;

  for (const entry of entries) {
    if (entry.kind !== 'pdf') continue;
    const source = await loadPdf(entry.bytes, entry.slideId);
    const first = source.getPage(0).getSize();
    size = [first.width, first.height];
    break;
  }
  const [width, height] = size ?? DEFAULT_PAGE;

  for (const entry of entries) {
    const firstPage = deck.getPageCount() + 1;
    if (entry.kind === 'pdf') {
      const source = await loadPdf(entry.bytes, entry.slideId);
      const pages = await deck.copyPages(source, source.getPageIndices());
      for (const page of pages) deck.addPage(page);
    } else {
      const page = deck.addPage([width, height]);
      page.drawRectangle({ x: 0, y: 0, width, height, color: rgb(0.96, 0.96, 0.95) });
      const margin = height * 0.07;
      const titleSize = height * 0.075;
      page.drawText(fitText(entry.title, bold, titleSize, width - 2 * margin), {
        x: margin,
        y: height - margin - titleSize,
        size: titleSize,
        font: bold,
        color: rgb(0.1, 0.1, 0.12),
      });
      const captionSize = height * 0.045;
      const captionY = margin;
      if (entry.caption.trim()) {
        page.drawText(fitText(entry.caption, font, captionSize, width - 2 * margin), {
          x: margin,
          y: captionY,
          size: captionSize,
          font,
          color: rgb(0.3, 0.3, 0.33),
        });
      }
      const top = height - 2 * margin - titleSize;
      const bottom = captionY + captionSize + margin * 0.6;
      if (entry.poster && top > bottom) {
        const image = await deck.embedPng(entry.poster).catch(() => null);
        if (image) {
          const scale = Math.min((width - 2 * margin) / image.width, (top - bottom) / image.height);
          const drawWidth = image.width * scale;
          const drawHeight = image.height * scale;
          page.drawImage(image, {
            x: (width - drawWidth) / 2,
            y: bottom + (top - bottom - drawHeight) / 2,
            width: drawWidth,
            height: drawHeight,
          });
        }
      } else if (top > bottom) {
        page.drawText('Animation: render the video slide to include its poster frame.', {
          x: margin,
          y: (top + bottom) / 2,
          size: captionSize,
          font,
          color: rgb(0.45, 0.45, 0.48),
        });
      }
    }
    slides.push({ slideId: entry.slideId, firstPage, pageCount: deck.getPageCount() - firstPage + 1 });
  }
  return { bytes: await deck.save(), pageCount: deck.getPageCount(), slides };
}

async function loadPdf(bytes: Uint8Array, slideId: string): Promise<PDFDocument> {
  try {
    const document = await PDFDocument.load(bytes);
    if (document.getPageCount() < 1) throw new Error('empty PDF');
    return document;
  } catch (cause) {
    throw new ProjectError('OUTPUT_FAILED', `The built PDF for ${slideId} cannot be read.`, { cause });
  }
}

// Standard PDF fonts only cover WinAnsi; replace other characters so export never fails on text.
function fitText(text: string, font: PDFFont, size: number, maxWidth: number): string {
  let safe = '';
  for (const character of text.replace(/\s+/g, ' ').trim()) {
    try {
      font.encodeText(character);
      safe += character;
    } catch {
      safe += '?';
    }
  }
  while (safe.length > 1 && font.widthOfTextAtSize(safe, size) > maxWidth) {
    safe = `${safe.slice(0, -2).trimEnd()}…`;
    try {
      font.encodeText(safe);
    } catch {
      safe = safe.replace('…', '...');
    }
  }
  return safe;
}
