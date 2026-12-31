const breaks = /\r\n?|\n/g

export const toLf = (text: string) => text.replace(breaks, '\n')

/** Puts LF editor text back into the line endings of the file it came from. */
export function restoreLineEndings(text: string, original: string) {
  const endings: string[] = original.match(breaks) ?? []
  if (!endings.some((ending) => ending !== '\n')) return text
  if (endings.every((ending) => ending === '\r\n'))
    return text.replaceAll('\n', '\r\n')

  // Mixed endings: unchanged leading and trailing lines keep their own.
  const before = toLf(original).split('\n')
  const lines = text.split('\n')
  const shared = Math.min(before.length, lines.length)
  let head = 0
  while (head < shared && before[head] === lines[head]) head++
  let tail = 0
  while (tail < shared - head && before.at(-1 - tail) === lines.at(-1 - tail))
    tail++
  const usual =
    endings.filter((ending) => ending === '\r\n').length * 2 >= endings.length
      ? '\r\n'
      : '\n'
  return lines
    .map((line, index) => {
      if (index === lines.length - 1) return line
      if (index < head) return line + (endings[index] ?? usual)
      const old = index - lines.length + before.length
      return line + (index >= lines.length - tail ? endings[old] : usual)
    })
    .join('')
}
