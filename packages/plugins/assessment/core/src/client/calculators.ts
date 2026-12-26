import type { InputSchema } from '@qualy/value-schema'

/**
 * The half of a calculator that runs on a page.
 *
 * While a reviewer sets a determination they are told what it comes to. A
 * calculator that can take its arithmetic along (`PreparedCalculator.portable`)
 * registers here what does it on the page, from its plugin's browser module,
 * and the answer is there as the key goes down. One that has no such half, or
 * a browser that cannot run it, leaves the question to the server, which is
 * also the one that works the amount out that counts.
 */

export type LocalAnswer =
  | { readonly kind: 'amount'; readonly amount: string }
  | { readonly kind: 'refused'; readonly reason: string }

/** null where it could not be worked out here, whatever the reason: the server is asked then */
export type LocalCalculator = (
  input: Readonly<Record<string, unknown>>,
) => Promise<LocalAnswer | null>

export interface LocalCalculatorEntry {
  /** the reference configurations name it by, as its registration on the server has it */
  readonly ref: string
  /** brings what does the arithmetic, once somebody needs it */
  readonly load: () => Promise<
    (portable: unknown, inputSchema: InputSchema) => LocalCalculator | null
  >
}

const entries = new Map<string, LocalCalculatorEntry>()

export const registerLocalCalculator = (entry: LocalCalculatorEntry): (() => void) => {
  entries.set(entry.ref, entry)
  return () => {
    if (entries.get(entry.ref) === entry) entries.delete(entry.ref)
  }
}

export const localCalculator = (ref: string): LocalCalculatorEntry | undefined => entries.get(ref)
