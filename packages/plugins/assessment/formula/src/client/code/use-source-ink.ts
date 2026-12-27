import { useEffect, useMemo, useState } from 'react'
import type { FormulaLanguageClient } from '../language/index.ts'
import { linesOf } from './CodeLines.tsx'
import { highlightFormulaSource, inkOf, type SourceInk } from './source-highlight.ts'

/**
 * A source in colour, line by line; null until it is, and for good where it
 * cannot be coloured. The words are the source's either way: a colouring that
 * does not line up with it is not drawn.
 */
export const useSourceInk = (
  source: string,
  language: FormulaLanguageClient | null,
): SourceInk | null => {
  const text = useMemo(() => linesOf(source).join('\n'), [source])
  const [answer, setAnswer] = useState<{ readonly of: string; readonly ink: SourceInk | null }>()
  useEffect(() => {
    if (language === null || text === '' || inkOf(text, language) !== undefined) return
    let live = true
    void highlightFormulaSource(text, language).then((ink) => {
      if (live) setAnswer({ of: text, ink })
    })
    return () => {
      live = false
    }
  }, [text, language])
  // one that was coloured before is in colour from the first frame
  const ink =
    language === null ? null : (inkOf(text, language) ?? (answer?.of === text ? answer.ink : null))
  return ink !== null && ink.length === linesOf(source).length ? ink : null
}
