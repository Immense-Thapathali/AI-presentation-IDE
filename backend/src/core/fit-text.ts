import type { PDFFont } from 'pdf-lib';

// Standard PDF fonts only cover WinAnsi; replace other characters so text never fails a build or export.
export function fitText(text: string, font: PDFFont, size: number, maxWidth: number): string {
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
