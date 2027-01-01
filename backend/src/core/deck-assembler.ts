import {
  BlendMode, PDFDocument, PDFHexString, PDFName, StandardFonts, fill, popGraphicsState, pushGraphicsState,
  rectangle, rgb, setFillingRgbColor, type PDFFont, type PDFPage, type PDFRef,
} from 'pdf-lib';
import { ProjectError } from './errors.js';
import { fitText } from './fit-text.js';
import { SLIDE_NUMBER_STYLE, type SlideNumberPosition } from './slide-numbers.js';

// Default 16:9 Beamer frame (160 mm x 90 mm) used when no slide PDF sets the size.
const DEFAULT_PAGE: [number, number] = [453.54, 255.12];
// Portrait sizes in PDF points.
const PAPER = { a4: [595.28, 841.89], letter: [612, 792] } as const;
const PAPER_MARGIN = 36;

export type PaperSize = 'slide' | keyof typeof PAPER;
export type PageOrientation = 'landscape' | 'portrait';

export interface DeckLayout {
  numberPosition?: SlideNumberPosition | undefined;
  paper?: PaperSize | undefined;
  orientation?: PageOrientation | undefined;
}

export type DeckEntry = {
  slideId: string;
  /** Names the slide in the PDF outline. */
  title: string;
  section?: { id: string; title: string } | undefined;
  number?: number | undefined;
} & (
  | { kind: 'pdf'; bytes: Uint8Array }
  | {
    kind: 'placeholder';
    caption: string;
    poster: Uint8Array | null;
    /** Leaves the picture area empty on purpose, with no missing-poster note. */
    omitMedia?: boolean;
  }
);

export interface AssembledDeck {
  bytes: Uint8Array;
  pageCount: number;
  slides: Array<{ slideId: string; firstPage: number; pageCount: number }>;
}

/**
 * Concatenates per-slide outputs. Every text slide PDF was compiled inside the
 * deck template, so the deck is page-for-page identical to single-slide builds.
 */
export async function assembleDeck(
  entries: DeckEntry[],
  title: string,
  layout: DeckLayout = {},
): Promise<AssembledDeck> {
  if (entries.length === 0) {
    throw new ProjectError('EXPORT_EMPTY', 'No slides match the selected export options.');
  }
  const deck = await PDFDocument.create();
  deck.setTitle(title);
  deck.setProducer('Kernova Slides');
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
      for (const page of pages) {
        deck.addPage(page);
        if (entry.number !== undefined) paintWhiteBackdrop(page);
      }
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
      } else if (top > bottom && !entry.omitMedia) {
        page.drawText('Animation: render the video slide to include its poster frame.', {
          x: margin,
          y: (top + bottom) / 2,
          size: captionSize,
          font,
          color: rgb(0.45, 0.45, 0.48),
        });
      }
    }
    const pageCount = deck.getPageCount() - firstPage + 1;
    if (entry.number !== undefined) {
      for (let index = firstPage - 1; index < deck.getPageCount(); index += 1) {
        drawSlideNumber(deck.getPage(index), String(entry.number), font, layout.numberPosition);
      }
    }
    slides.push({ slideId: entry.slideId, firstPage, pageCount });
  }
  const output = layout.paper && layout.paper !== 'slide'
    ? await placeOnPaper(deck, title, layout.paper, layout.orientation ?? 'landscape')
    : deck;
  addOutline(output, entries, slides.map((slide) => slide.firstPage));
  return { bytes: await output.save(), pageCount: output.getPageCount(), slides };
}

interface OutlineItem {
  title: string;
  page: number;
  children: OutlineItem[];
}

/** One bookmark per slide, nested under its section. `firstPages` start at 1. */
function addOutline(document: PDFDocument, entries: DeckEntry[], firstPages: number[]): void {
  const items: OutlineItem[] = [];
  let section: string | undefined;
  entries.forEach((entry, index) => {
    const page = firstPages[index]!;
    if (entry.section && entry.section.id !== section) {
      items.push({ title: entry.section.title, page, children: [] });
    }
    section = entry.section?.id;
    (entry.section ? items.at(-1)!.children : items).push({ title: entry.title, page, children: [] });
  });

  const { context } = document;
  const write = (siblings: OutlineItem[], parent: PDFRef) => {
    const references = siblings.map(() => context.nextRef());
    siblings.forEach((item, index) => {
      const reference = references[index]!;
      const previous = references[index - 1];
      const next = references[index + 1];
      const children = item.children.length ? write(item.children, reference) : null;
      context.assign(reference, context.obj({
        Title: PDFHexString.fromText(item.title.replace(/\s+/g, ' ').trim()),
        Parent: parent,
        Dest: [document.getPage(item.page - 1).ref, PDFName.of('Fit')],
        ...(previous && { Prev: previous }),
        ...(next && { Next: next }),
        ...children,
      }));
    });
    return {
      First: references[0]!,
      Last: references.at(-1)!,
      Count: siblings.reduce((sum, item) => sum + 1 + item.children.length, 0),
    };
  };
  const root = context.nextRef();
  context.assign(root, context.obj({ Type: 'Outlines', ...write(items, root) }));
  document.catalog.set(PDFName.of('Outlines'), root);
}

function drawSlideNumber(page: PDFPage, text: string, font: PDFFont, position: SlideNumberPosition = 'right'): void {
  const { x, y, width, height } = page.getCropBox();
  const size = height * SLIDE_NUMBER_STYLE.fontSize;
  const textWidth = font.widthOfTextAtSize(text, size);
  const inset = width * SLIDE_NUMBER_STYLE.inset;
  const left = position === 'left' ? inset : position === 'center' ? (width - textWidth) / 2 : width - inset - textWidth;
  const { gray } = SLIDE_NUMBER_STYLE;
  page.drawText(text, {
    x: x + left,
    y: y + height * SLIDE_NUMBER_STYLE.baseline,
    size,
    font,
    color: rgb(gray, gray, gray),
    blendMode: BlendMode.Difference,
  });
}

// Difference blending needs an opaque backdrop; LaTeX pages often paint none.
function paintWhiteBackdrop(page: PDFPage): void {
  const { x, y, width, height } = page.getMediaBox();
  const { context } = page.doc;
  page.node.normalize();
  page.node.wrapContentStreams(
    context.register(context.contentStream([
      pushGraphicsState(),
      setFillingRgbColor(1, 1, 1),
      rectangle(x, y, width, height),
      fill(),
      popGraphicsState(),
      pushGraphicsState(),
    ])),
    context.register(context.contentStream([popGraphicsState()])),
  );
}

/** Centres each slide page on printer paper; links inside pages are not carried over. */
async function placeOnPaper(
  deck: PDFDocument,
  title: string,
  paper: keyof typeof PAPER,
  orientation: PageOrientation,
): Promise<PDFDocument> {
  const [short, long] = PAPER[paper];
  const [width, height] = orientation === 'portrait' ? [short, long] : [long, short];
  const output = await PDFDocument.create();
  output.setTitle(title);
  output.setProducer('Kernova Slides');
  const source = await PDFDocument.load(await deck.save());
  for (const slide of await output.embedPdf(source, source.getPageIndices())) {
    const scale = Math.min((width - 2 * PAPER_MARGIN) / slide.width, (height - 2 * PAPER_MARGIN) / slide.height);
    output.addPage([width, height]).drawPage(slide, {
      x: (width - slide.width * scale) / 2,
      y: (height - slide.height * scale) / 2,
      width: slide.width * scale,
      height: slide.height * scale,
    });
  }
  return output;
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
