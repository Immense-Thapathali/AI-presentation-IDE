export type DiffRow =
  | { kind: 'same' | 'add' | 'remove'; text: string }
  | { kind: 'skip'; count: number }

const CONTEXT = 3
// Beyond this many line pairs the changed region is shown as remove + add.
const MAX_CELLS = 4_000_000

function changed(before: string[], after: string[]): DiffRow[] {
  const remove = (text: string): DiffRow => ({ kind: 'remove', text })
  const add = (text: string): DiffRow => ({ kind: 'add', text })
  if (before.length * after.length > MAX_CELLS) {
    return [...before.map(remove), ...after.map(add)]
  }
  // Longest common subsequence lengths of every suffix pair.
  const lengths = Array.from(
    { length: before.length + 1 },
    () => new Uint32Array(after.length + 1),
  )
  for (let i = before.length - 1; i >= 0; i--) {
    for (let j = after.length - 1; j >= 0; j--) {
      lengths[i][j] =
        before[i] === after[j]
          ? lengths[i + 1][j + 1] + 1
          : Math.max(lengths[i + 1][j], lengths[i][j + 1])
    }
  }
  const rows: DiffRow[] = []
  let i = 0
  let j = 0
  while (i < before.length || j < after.length) {
    if (i < before.length && j < after.length && before[i] === after[j]) {
      rows.push({ kind: 'same', text: before[i] })
      i++
      j++
    } else if (
      j === after.length ||
      (i < before.length && lengths[i + 1][j] >= lengths[i][j + 1])
    ) {
      rows.push(remove(before[i++]))
    } else {
      rows.push(add(after[j++]))
    }
  }
  return rows
}

/** Line diff with unchanged runs collapsed around the changes. */
export function diffLines(original: string, proposed: string): DiffRow[] {
  const before = original.split('\n')
  const after = proposed.split('\n')
  let start = 0
  while (
    start < before.length &&
    start < after.length &&
    before[start] === after[start]
  )
    start++
  let end = 0
  while (
    end < before.length - start &&
    end < after.length - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  )
    end++
  const same = (text: string): DiffRow => ({ kind: 'same', text })
  const rows = [
    ...before.slice(0, start).map(same),
    ...changed(
      before.slice(start, before.length - end),
      after.slice(start, after.length - end),
    ),
    ...before.slice(before.length - end).map(same),
  ]

  const visible = rows.map(() => false)
  rows.forEach((row, index) => {
    if (row.kind === 'same') return
    for (let near = index - CONTEXT; near <= index + CONTEXT; near++) {
      if (near >= 0 && near < rows.length) visible[near] = true
    }
  })
  const result: DiffRow[] = []
  rows.forEach((row, index) => {
    if (visible[index]) return result.push(row)
    const last = result.at(-1)
    if (last?.kind === 'skip') last.count++
    else result.push({ kind: 'skip', count: 1 })
  })
  return result
}
