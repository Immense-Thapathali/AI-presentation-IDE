import { ProjectError } from './errors.js';
import { z } from 'zod';
import { normalizeProjectPath } from './path-safety.js';
import type { ProjectStore } from './project-store.js';
import {
  isSearchBinaryPath,
  isSearchExcludedName,
  isSearchExcludedPath,
  isSearchText,
  searchText,
  SEARCH_DEFAULT_RESULTS,
  SEARCH_MAX_BYTES,
  SEARCH_MAX_FILE_BYTES,
  SEARCH_MAX_FILES,
  SEARCH_MAX_QUERY,
  SEARCH_MAX_RESULTS,
  type SearchMatch,
} from './project-search-text.js';

export const searchFilesSchema = z.object({
  query: z.string().min(1).max(SEARCH_MAX_QUERY),
  directory: z.string().min(1).optional(),
  caseSensitive: z.boolean().optional(),
  limit: z.number().int().min(1).max(SEARCH_MAX_RESULTS).optional(),
});

export async function searchProjectFiles(
  store: ProjectStore,
  { query, directory, caseSensitive, limit = SEARCH_DEFAULT_RESULTS }: z.infer<typeof searchFilesSchema>,
) {
  const base = directory === undefined ? undefined : normalizeProjectPath(directory);
  if (base && isSearchExcludedPath(base)) {
    throw new ProjectError('INVALID_PATH', 'This project area is not accessible through file tools.');
  }
  const paths = await store.listFiles(base, SEARCH_MAX_FILES + 1, isSearchExcludedName);
  const findMatches = searchText(query, caseSensitive);
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  const matches: SearchMatch[] = [];
  let truncated = paths.length > SEARCH_MAX_FILES;
  let scannedFiles = 0;
  let skippedFiles = 0;
  let scannedBytes = 0;

  files: for (const path of paths.slice(0, SEARCH_MAX_FILES)) {
    const safe = base ? `${base}/${path}` : path;
    if (isSearchExcludedPath(safe)) continue;
    if (isSearchBinaryPath(safe)) {
      skippedFiles += 1;
      continue;
    }
    const size = await store.fileSize(safe);
    if (size > SEARCH_MAX_FILE_BYTES || scannedBytes + size > SEARCH_MAX_BYTES) {
      skippedFiles += 1;
      if (size <= SEARCH_MAX_FILE_BYTES) truncated = true;
      continue;
    }

    const bytes = await store.readBinary(safe);
    scannedFiles += 1;
    scannedBytes += bytes.byteLength;
    if (scannedBytes > SEARCH_MAX_BYTES) {
      truncated = true;
      break;
    }

    let content: string;
    try {
      content = decoder.decode(bytes);
    } catch {
      skippedFiles += 1;
      continue;
    }
    if (bytes.byteLength > SEARCH_MAX_FILE_BYTES || !isSearchText(content)) {
      skippedFiles += 1;
      continue;
    }

    for (const match of findMatches(safe, content)) {
      if (matches.length === limit) {
        truncated = true;
        break files;
      }
      matches.push(match);
    }
  }
  return { query, matches, truncated, scannedFiles, skippedFiles, scannedBytes };
}
