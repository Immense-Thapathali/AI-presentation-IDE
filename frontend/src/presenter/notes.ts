import type { ApiClient } from '../api/client';
import type { SlideSummary } from '../api/types';

/**
 * Slide notes live in `slides/{id}/slide.json` (speaker notes metadata), not in
 * the `SlideSummary` the project list returns, so presenter mode reads the
 * file directly through the existing file API instead of a dedicated endpoint.
 */
export async function fetchSlideNotes(apiClient: ApiClient, slide: SlideSummary): Promise<string> {
  if (apiClient.mode !== 'http') return '';
  try {
    const { content } = await apiClient.readFile(`slides/${slide.id}/slide.json`);
    const parsed = JSON.parse(content) as { notes?: string };
    return typeof parsed.notes === 'string' ? parsed.notes : '';
  } catch {
    return '';
  }
}
