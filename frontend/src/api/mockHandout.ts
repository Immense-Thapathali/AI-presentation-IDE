function pdfString(text: string) {
  return text.replace(/[^\x20-\x7e]/g, '?').replace(/[()\\]/g, '\\$&')
}

export function mockHandout(
  title: string,
  slides: readonly { title: string; type: 'text' | 'video' | 'interactive' }[],
): Blob {
  const pages = slides.map((_, i) => 4 + i * 2)
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pages.map((p) => `${p} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  for (const [i, slide] of slides.entries()) {
    const page = pages[i]
    const lines = [
      'MOCK HANDOUT - NO REAL RENDER',
      title,
      `${i + 1}. ${slide.title}`,
      slide.type === 'video'
        ? 'Video placeholder'
        : slide.type === 'interactive'
          ? 'Interactive slide static fallback'
          : 'Text slide placeholder',
    ]
    const stream = `BT /F1 16 Tf 24 TL 48 744 Td ${lines.map((line) => `(${pdfString(line.slice(0, 70))}) Tj`).join(' T* ')} ET\n`
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${page + 1} 0 R >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,
    )
  }
  let pdf = '%PDF-1.4\n'
  const offsets = objects.map((object, i) => {
    const offset = pdf.length
    pdf += `${i + 1} 0 obj\n${object}\nendobj\n`
    return offset
  })
  const xref = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  pdf += offsets
    .map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`)
    .join('')
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return new Blob([pdf], { type: 'application/pdf' })
}
