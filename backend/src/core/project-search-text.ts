export const SEARCH_MAX_FILE_BYTES = 256 * 1024;
export const SEARCH_MAX_BYTES = 2 * 1024 * 1024;
export const SEARCH_MAX_FILES = 2_000;
export const SEARCH_MAX_RESULTS = 100;
export const SEARCH_DEFAULT_RESULTS = 50;
export const SEARCH_MAX_QUERY = 500;

export interface SearchMatch {
  path: string;
  line: number;
  column: number;
  text: string;
}

export function isSearchExcludedName(name: string): boolean {
  return ['build', '.slideforge', '.git', 'node_modules'].includes(name.toLowerCase());
}

export function isSearchExcludedPath(path: string): boolean {
  return path.split('/').some(isSearchExcludedName);
}

export function isSearchBinaryPath(path: string): boolean {
  return /\.(?:pdf|png|jpe?g|gif|webp|mp[34]|mov|webm|zip|pos|woff2?)$/i.test(path);
}

export function isSearchText(content: string): boolean {
  return !/[\x00-\x08\x0e-\x1f\x7f]/.test(content);
}

export function searchText(query: string, caseSensitive = false) {
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const expression = new RegExp(escaped, caseSensitive ? 'gu' : 'giu');
  return function* (path: string, content: string): Generator<SearchMatch> {
    const lines = content.split(/\r\n?|\n/);
    for (const [index, line] of lines.entries()) {
      for (const match of line.matchAll(expression)) {
        const column = match.index + 1;
        const start = Math.max(0, column - 81);
        const end = Math.min(line.length, start + 240);
        yield {
          path,
          line: index + 1,
          column,
          text: `${start > 0 ? '…' : ''}${line.slice(start, end)}${end < line.length ? '…' : ''}`,
        };
      }
    }
  };
}
