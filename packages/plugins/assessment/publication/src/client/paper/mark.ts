import { createContext, use } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// Which part of a paper the settings beside it are about: it is outlined
// while somebody is at them, so what they change is found at a glance.

export type PaperPart = 'head' | 'time' | 'own' | 'list'

export const PaperMark = createContext<PaperPart | null>(null)

const styles = stylex.create({
  marked: {
    outlineWidth: 2,
    outlineStyle: 'solid',
    outlineColor: tokens.foreground,
    outlineOffset: 4,
    borderRadius: 8,
  },
  inside: { outlineOffset: -5 },
})

/** the outline of a part, where that is what the settings are about */
export const useMark = (part: PaperPart, inside = false): stylex.StyleXStyles =>
  use(PaperMark) === part ? [styles.marked, inside && styles.inside] : null
