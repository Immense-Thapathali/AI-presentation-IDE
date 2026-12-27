import { join } from 'node:path';
import { ProjectError } from '../core/errors.js';
import type { TextSlide } from '../core/model.js';
import { validateSlideFilename, validateSlideId } from '../core/path-safety.js';
import type { SlideEngine } from './types.js';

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
  starterSlide: () => '',
  createWrapper(slide: TextSlide) {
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
    lines.push(
      `\\graphicspath{{${slideDirectory}/build/figures/}}`,
      '\\begin{document}',
      `\\input{${slideDirectory}/${source}}`,
      '\\end{document}',
      '',
    );
    return { filename: '_wrapper.tex', contents: lines.join('\n') };
  },
  async compile({ workspace, wrapperPath, outputDirectory, tools, run }) {
    await run(tools.latex, [
      '-no-shell-escape',
      '-interaction=nonstopmode',
      '-halt-on-error',
      '-file-line-error',
      `-output-directory=${toolPath(workspace, outputDirectory)}`,
      toolPath(workspace, wrapperPath),
    ], 'LaTeX');
    return join(outputDirectory, '_wrapper.pdf');
  },
  estimateMockPages: (source) => 1 + [...source.matchAll(/\\pause\b/g)].length,
};

function toolPath(root: string, target: string): string {
  return target.slice(root.length + 1).split(/[\\/]/).join('/');
}

