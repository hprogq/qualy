import { isProposed, proposedAs } from '@qualy/ui-contract'

// What one of the things of a change goes by while it is not there: which one
// it is, of which change of the conversation. Its page has it in the address
// where another thing has its id.

export const proposalOf = (change: number, line: number): string =>
  proposedAs(`${String(change)}.${String(line)}`)

export const proposalIn = (
  id: string,
): { readonly change: number; readonly line: number } | undefined => {
  const [, change, line] = (isProposed(id) && /(\d+)\.(\d+)$/.exec(id)) || []
  return change && line ? { change: Number(change), line: Number(line) } : undefined
}
