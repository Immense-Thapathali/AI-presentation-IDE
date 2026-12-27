// Helpers for the mock AI provider. No model is called and nothing is sent.

export const mockHash = (value: string) => {
  let hash = 0x811c9dc5
  for (let index = 0; index < value.length; index++) {
    hash = Math.imul(hash ^ value.charCodeAt(index), 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

/** A predictable, visible edit: fix MOCK_ERROR lines, otherwise add a line. */
export function mockAiEdit(source: string): string {
  if (source.includes('MOCK_ERROR')) {
    return source
      .split('\n')
      .filter((line) => !line.includes('MOCK_ERROR'))
      .join('\n')
  }
  const end = source.lastIndexOf('\\end{frame}')
  if (end !== -1) {
    return `${source.slice(0, end)}\\par Mock AI edit\n${source.slice(end)}`
  }
  return `${source.replace(/\n*$/, '\n')}\nMock AI edit\n`
}
