import { join } from 'node:path';
import { ProjectError } from '../core/errors.js';
import type { TextSlide } from '../core/model.js';
import { validateSlideFilename, validateSlideId } from '../core/path-safety.js';
import { TYPST_REQUIRED_PACKAGES } from './typst-pins.js';
import type { SlideEngine } from './types.js';

const pin = (name: string) => {
  const found = TYPST_REQUIRED_PACKAGES.find((item) => item.name === name);
  if (!found) throw new Error(`Missing Typst pin for ${name}`);
  return `@preview/${found.name}:${found.version}`;
};

export const TYPST_DECK_TEMPLATE = `// Kernova Slides deck template (Typst + Touying).
// Every slide is compiled inside \`deck-theme\`, for single-slide previews and the full deck alike.
// Package versions are pinned and vendored by the managed toolchain; builds never download packages.
#import "${pin('touying')}": *
#import themes.simple: *
#import "${pin('fletcher')}" as fletcher: diagram, node, edge
#import "${pin('cetz')}"

#let accent = rgb("#1f6f8b")

#let deck-theme(body) = {
  // No slide counter: each slide is compiled on its own, so a counter would always read 1/1.
  show: simple-theme.with(
    aspect-ratio: "16-9",
    footer-right: none,
    config-colors(primary: accent),
  )
  set text(size: 22pt)
  show math.equation: set text(fill: rgb("#1b2430"))
  body
}
`;

export const typstEngine: SlideEngine = {
  id: 'typst',
  label: 'Typst (Touying)',
  diagnosticSource: 'typst',
  sourceFilename: 'slide.typ',
  sourceExtension: '.typ',
  templateFiles: { 'template/deck.typ': TYPST_DECK_TEMPLATE },
  starterSlide: (title) => [
    '#import "/template/deck.typ": *',
    '',
    `== ${escapeTypstMarkup(title.replace(/[\r\n]+/g, ' ').trim())}`,
    '',
    '- First point',
    '',
  ].join('\n'),
  createWrapper(slide: TextSlide) {
    const id = validateSlideId(slide.id);
    const source = validateSlideFilename(slide.source);
    const override = slide.override === null ? null : validateSlideFilename(slide.override);
    if (slide.type !== 'text') {
      throw new ProjectError('INVALID_SLIDE', 'Only text slides have a Typst wrapper.');
    }
    const lines = ['#import "/template/deck.typ": deck-theme'];
    // A slide override is a Typst module that exports its own `deck-theme`.
    if (override !== null) lines.push(`#import "/slides/${id}/${override}": deck-theme as slide-theme`);
    lines.push(
      `#show: ${override === null ? 'deck-theme' : 'slide-theme'}`,
      `#include "/slides/${id}/${source}"`,
      '',
    );
    return { filename: '_wrapper.typ', contents: lines.join('\n') };
  },
  async compile({ workspace, wrapperPath, outputDirectory, tools, run }) {
    if (!tools.typst || !tools.typstPackagePath) {
      throw new ProjectError('TOOLCHAIN_NOT_READY', 'Typst is not ready. Run npm run toolchain:setup.');
    }
    const pdfPath = join(outputDirectory, '_wrapper.pdf');
    const emptyCache = join(workspace, '.typst-cache');
    await run(tools.typst, [
      'compile',
      '--root', workspace,
      '--package-path', tools.typstPackagePath,
      '--package-cache-path', emptyCache,
      '--ignore-system-fonts',
      '--font-path', join(workspace, 'template', 'fonts'),
      '--diagnostic-format', 'short',
      wrapperPath,
      pdfPath,
    ], 'Typst', {
      // Vendored packages only: route any download attempt to a closed local port.
      HTTPS_PROXY: 'http://127.0.0.1:9',
      HTTP_PROXY: 'http://127.0.0.1:9',
      ALL_PROXY: 'http://127.0.0.1:9',
      NO_PROXY: '',
      TYPST_FONT_PATHS: '',
    });
    return pdfPath;
  },
  estimateMockPages: (source) =>
    Math.max(1, [...source.matchAll(/^==(?!=)\s/gm)].length) + [...source.matchAll(/#pause\b/g)].length,
};

/** Escapes characters with markup meaning so any slide title is literal heading text. */
export function escapeTypstMarkup(text: string): string {
  return text.replace(/[\\#$@*_`<>[\]~/=\-+]/g, (character) => `\\${character}`);
}
