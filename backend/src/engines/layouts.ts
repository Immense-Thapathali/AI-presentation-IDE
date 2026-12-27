// Kept free of platform dependencies so the browser mock and editor use the same templates.
export const SLIDE_LAYOUTS = [
  'title-content',
  'two-column',
  'figure',
  'equation',
  'theorem',
  'code',
  'section',
] as const;

export type SlideLayout = typeof SLIDE_LAYOUTS[number];
type Engine = 'beamer' | 'typst';

export function isSlideLayout(value: unknown): value is SlideLayout {
  return SLIDE_LAYOUTS.some((layout) => value === layout);
}

const beamerBodies: Record<SlideLayout, string> = {
  'title-content': String.raw`\begin{itemize}
  \item First point
  \item Second point
\end{itemize}`,
  'two-column': String.raw`\begin{columns}[T,onlytextwidth]
  \begin{column}{0.47\textwidth}
    \textbf{Left column}\par
    First idea
  \end{column}
  \begin{column}{0.47\textwidth}
    \textbf{Right column}\par
    Second idea
  \end{column}
\end{columns}`,
  figure: String.raw`\begin{figure}
  \centering
  % Replace the box with \includegraphics[width=.55\linewidth]{assets/example.png}
  \fbox{\rule{0pt}{2.5cm}\rule{.55\linewidth}{0pt}}
  \caption{Describe the figure.}
\end{figure}`,
  equation: String.raw`\[
  E = mc^2
\]`,
  theorem: String.raw`\begin{theorem}
  State the result here.
\end{theorem}`,
  code: String.raw`{\ttfamily print("Hello, world!")\par}`,
  section: String.raw`{\centering\Large Section overview\par}`,
};

const typstBodies: Record<SlideLayout, string> = {
  'title-content': '- First point\n- Second point',
  'two-column': `#grid(
  columns: (1fr, 1fr),
  gutter: 1em,
  [*Left column* \\ First idea],
  [*Right column* \\ Second idea],
)`,
  figure: `#figure(
  // Replace the box with image("/assets/example.png", width: 55%).
  rect(width: 55%, height: 25mm),
  caption: [Describe the figure.],
)`,
  equation: '$ E = m c^2 $',
  theorem: `#block(stroke: 0.5pt, inset: 0.6em, radius: 3pt, width: 100%)[
  *Theorem.* State the result here.
]`,
  code: '#raw("print(\\"Hello, world!\\")", lang: "python", block: true)',
  section: '#align(center)[#text(size: 1.4em)[Section overview]]',
};

const latexEscapes: Record<string, string> = {
  '\\': '\\textbackslash{}',
  '{': '\\{',
  '}': '\\}',
  '$': '\\$',
  '&': '\\&',
  '#': '\\#',
  '%': '\\%',
  '_': '\\_',
  '^': '\\textasciicircum{}',
  '~': '\\textasciitilde{}',
  '<': '\\textless{}',
  '>': '\\textgreater{}',
  '|': '\\textbar{}',
};

export function layoutSource(engine: Engine, layout: SlideLayout, title: string): string {
  // Titles are metadata, not markup; keep them on one source line.
  const oneLine = Array.from(title, (char) =>
    char.charCodeAt(0) < 32 || char === '\x7f' ? ' ' : char,
  ).join('').replace(/\s+/g, ' ').trim();
  if (engine === 'typst') {
    const heading = `#text(${JSON.stringify(oneLine)})`;
    return layout === 'section'
      ? `= ${heading}\n`
      : `== ${heading}\n\n${typstBodies[layout]}\n`;
  }
  const heading = oneLine.replace(/[\\{}$&#%_^~<>|]/g, (char) => latexEscapes[char]!);
  if (layout === 'section') {
    return [
      `\\section{${heading}}`,
      '\\begin{frame}[plain]',
      `\\centering\\Huge ${heading}\\par`,
      '\\end{frame}',
      '',
    ].join('\n');
  }
  const body = layout === 'code'
    ? '\\begin{verbatim}\nprint("Hello, world!")\n\\end{verbatim}'
    : beamerBodies[layout];
  return [
    layout === 'code' ? '\\begin{frame}[fragile]' : '\\begin{frame}',
    `\\frametitle{${heading}}`,
    body,
    '\\end{frame}',
    '',
  ].join('\n');
}

export function snippetSource(engine: Engine, layout: SlideLayout): string {
  return `\n${(engine === 'typst' ? typstBodies : beamerBodies)[layout]}\n`;
}
