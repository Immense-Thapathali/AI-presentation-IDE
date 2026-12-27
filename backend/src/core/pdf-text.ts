export interface PdfPoint {
  pageCount: number;
  pageHeight: number;
  /** The word under the point, and how many equal words precede it on the page. */
  word: { text: string; ordinal: number } | null;
}

const WORD = /[\p{L}\p{N}]+/gu;

/** `x` and `y` are PDF points from the top-left corner of the page. */
export async function inspectPdfPoint(
  pdfBytes: Uint8Array,
  pageNumber: number,
  x: number,
  y: number,
): Promise<PdfPoint> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({ data: Uint8Array.from(pdfBytes), verbosity: 0, useSystemFonts: false });
  try {
    const document = await task.promise;
    const pageCount = document.numPages;
    if (pageNumber > pageCount) return { pageCount, pageHeight: 0, word: null };
    const page = await document.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1 });
    const { items } = await page.getTextContent();
    const seen = new Map<string, number>();
    let word: PdfPoint['word'] = null;
    for (const item of items) {
      if (!('str' in item) || !item.str) continue;
      const [left, baseline] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]) as [number, number];
      const inside = x >= left && x <= left + item.width &&
        y >= baseline - item.height && y <= baseline + item.height * 0.3;
      // Glyph widths are not exposed, so assume they are even within one item.
      const at = inside && item.width > 0 ? Math.floor((x - left) / item.width * item.str.length) : -1;
      for (const match of item.str.normalize('NFKC').matchAll(WORD)) {
        const ordinal = seen.get(match[0]) ?? 0;
        seen.set(match[0], ordinal + 1);
        if (at >= match.index && at < match.index + match[0].length) {
          word = { text: match[0], ordinal };
        }
      }
    }
    return { pageCount, pageHeight: viewport.height, word };
  } finally {
    await task.destroy();
  }
}
