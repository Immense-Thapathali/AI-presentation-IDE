/**
 * Shared default Beamer theme used both when scaffolding a new project's
 * `template/preamble.tex` and by `fixtures/demo-lecture`, so a fresh project
 * and the checked-in demo render with the same look.
 */
export const DEFAULT_BEAMER_PREAMBLE = [
  '\\usetheme{default}',
  '\\usepackage{tikz}',
  '\\usepackage{pgfplots}',
  '\\usepackage{xcolor}',
  '\\usepackage{amsmath}',
  '\\pgfplotsset{compat=1.18}',
  '\\definecolor{slideaccent}{HTML}{176B87}',
  '\\setbeamercolor{structure}{fg=slideaccent}',
  '\\setbeamercolor{frametitle}{fg=slideaccent}',
  '\\setbeamertemplate{navigation symbols}{}',
  '',
].join('\n');
