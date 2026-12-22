export type EditorLanguage = 'latex' | 'python' | 'json' | 'text';

export function pathLanguage(path: string): EditorLanguage {
  if (path.endsWith('.py')) return 'python';
  if (path.endsWith('.tex')) return 'latex';
  if (path.endsWith('.json')) return 'json';
  return 'text';
}
