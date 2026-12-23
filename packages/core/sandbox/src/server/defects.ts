/**
 * A defect, for whoever reads this process's log: what it is of, what kind it
 * is and where it was thrown. Not its message, which may quote what somebody
 * wrote.
 */
export const logDefect = (of: string, thrown: unknown): void => {
  const { name, message, stack = '' } = thrown instanceof Error ? thrown : new Error()
  const frames = stack
    .replace(message, () => '')
    .split('\n')
    .filter((line) => /^\s+at /.test(line))
  console.error([`${of}: ${name}`, ...frames].join('\n'))
}
