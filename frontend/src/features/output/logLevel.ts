export type LogLevel = 'info' | 'warn' | 'error'
export interface ConsoleLogLine {
  id: string
  jobId?: string
  stream?: 'stdout' | 'stderr'
  line: string
  /** Explicit level; otherwise inferred from the text and stream. */
  level?: LogLevel
  timestamp?: string
}

export function logLevel(l: ConsoleLogLine): LogLevel {
  if (l.level) return l.level
  if (/\b(error|fatal|failed)\b|^!/i.test(l.line)) return 'error'
  if (/\bwarn(ing)?\b/i.test(l.line)) return 'warn'
  return l.stream === 'stderr' ? 'warn' : 'info'
}
