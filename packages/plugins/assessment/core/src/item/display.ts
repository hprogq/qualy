/**
 * What a question says about itself, as its display settings carry it.
 *
 * Read on both sides: the server checks and hands on the words, the browser
 * shows them. The settings are stored as they were sent, and an older
 * revision may hold none of these, so nothing here assumes a shape.
 */

const said = (displayConfig: unknown, key: 'description' | 'basis'): string | null => {
  const words = (displayConfig as Record<string, unknown> | null | undefined)?.[key]
  return typeof words === 'string' && words.trim() !== '' ? words.trim() : null
}

/** what to read before filing: who it applies to, what to attach */
export const descriptionOf = (displayConfig: unknown): string | null =>
  said(displayConfig, 'description')

/** the clause of the rules this question scores by, word for word */
export const basisOf = (displayConfig: unknown): string | null => said(displayConfig, 'basis')
