import { join } from 'node:path';
import { ProjectError } from '../core/errors.js';
import { LATEX_COMPILER_LABELS, type LatexCompiler, type TextSlide } from '../core/model.js';
import { validateSlideFilename, validateSlideId } from '../core/path-safety.js';
import type { SlideEngine, WrapperOptions } from './types.js';

export const BEAMER_PREAMBLE = [
  '\\usetheme{default}',
  '\\usepackage{tikz}',
  '\\usepackage{pgfplots}',
  '\\usepackage{xcolor}',
  '\\usepackage{amsmath}',
  '',
].join('\n');

export const beamerEngine: SlideEngine = {
  id: 'beamer',
  label: 'Beamer (LaTeX)',
  diagnosticSource: 'latex',
  sourceFilename: 'slide.tex',
  sourceExtension: '.tex',
  templateFiles: { 'template/preamble.tex': BEAMER_PREAMBLE },
  sourceMapFilename: '_wrapper.synctex.gz',
  starterSlide: () => '',
  createWrapper(slide: TextSlide, options?: WrapperOptions) {
    const id = validateSlideId(slide.id);
    const source = validateSlideFilename(slide.source);
    const override = slide.override === null ? null : validateSlideFilename(slide.override);
    if (slide.type !== 'text') {
      throw new ProjectError('INVALID_SLIDE', 'Only text slides have a Beamer wrapper.');
    }
    const slideDirectory = `slides/${id}`;
    const lines = [
      '\\documentclass[aspectratio=169]{beamer}',
      '\\input{template/preamble.tex}',
    ];
    if (override !== null) lines.push(`\\input{${slideDirectory}/${override}}`);
    if (options?.hidePageNumbers) {
      // Navigation symbols share the bottom-right corner with the deck's numbers.
      lines.push(
        '\\setbeamertemplate{page number in head/foot}{}',
        '\\setbeamertemplate{navigation symbols}{}',
      );
    }
    lines.push(
      `\\graphicspath{{${slideDirectory}/build/figures/}}`,
      '\\begin{document}',
      `\\input{${slideDirectory}/${source}}`,
      '\\end{document}',
      '',
    );
    return { filename: '_wrapper.tex', contents: lines.join('\n') };
  },
  async compile({ workspace, wrapperPath, outputDirectory, latexCompiler, tools, run }) {
    const executable = tools.latexCompilers[latexCompiler];
    if (!executable) throw latexCompilerNotReady(latexCompiler);
    await run(executable, [
      '-no-shell-escape',
      '-interaction=nonstopmode',
      '-halt-on-error',
      '-file-line-error',
      '-synctex=1',
      `-output-directory=${toolPath(workspace, outputDirectory)}`,
      toolPath(workspace, wrapperPath),
    ], latexCompiler === 'pdflatex' ? 'LaTeX' : LATEX_COMPILER_LABELS[latexCompiler]);
    return join(outputDirectory, '_wrapper.pdf');
  },
  estimateMockPages: (source) => 1 + [...source.matchAll(/\\pause\b/g)].length,
};

export function latexCompilerNotReady(compiler: LatexCompiler, reason?: string): ProjectError {
  return new ProjectError(
    'TOOLCHAIN_NOT_READY',
    `${LATEX_COMPILER_LABELS[compiler]} is not ready: ${reason ?? 'no executable path was reported. Run npm run toolchain:setup.'}`,
  );
}

function toolPath(root: string, target: string): string {
  return target.slice(root.length + 1).split(/[\\/]/).join('/');
}

