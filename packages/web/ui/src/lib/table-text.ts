// A table as the plain text of a clipboard carries it.

/** cells as they were copied, a row at a time */
export type Block = readonly (readonly string[])[]

/**
 * Text cells the way a sheet puts them on the clipboard: tabs between them, a
 * line for each row, and quotes around a cell that holds either.
 */
export const blockOfText = (text: string): Block => {
  const rows: string[][] = [[]]
  let cell = ''
  let quoted = false
  const source = text.replaceAll(/\r\n?/g, '\n').replace(/\n+$/, '')
  for (let at = 0; at < source.length; at += 1) {
    const sign = source[at]!
    if (quoted) {
      if (sign !== '"') cell += sign
      else if (source[at + 1] === '"') {
        cell += '"'
        at += 1
      } else quoted = false
    } else if (sign === '"' && cell === '') quoted = true
    else if (sign === '\t' || sign === '\n') {
      rows.at(-1)!.push(cell)
      cell = ''
      if (sign === '\n') rows.push([])
    } else cell += sign
  }
  rows.at(-1)!.push(cell)
  return rows
}
