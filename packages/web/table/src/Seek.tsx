import * as stylex from '@stylexjs/stylex'
import { SearchIcon } from 'lucide-react'
import { SearchField } from '@qualy/ui/search-field'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { useFind } from './use-find.ts'

const styles = stylex.create({
  field: {
    width: { default: 260, [breakpoints.phone]: 'auto' },
    flexGrow: { default: 0, [breakpoints.phone]: 1 },
    flexBasis: { default: 'auto', [breakpoints.phone]: 150 },
  },
  // on a phone it has a line of its own, over the keys beside it
  alone: { flexBasis: { default: 'auto', [breakpoints.phone]: '100%' } },
  whole: { width: '100%' },
  glyph: { width: 15, height: 15 },
})

/** the field a list is looked through in, at the head of its sheet */
export function Seek({
  label,
  sought,
  onSeek,
  take,
  alone = false,
  whole = false,
  autoFocus = false,
}: {
  /** what may be written in it, which is what it says while it is empty */
  label: string
  sought: string
  onSeek: (words: string) => void
  /** takes a whole list that was pasted instead of words, and says whether it was one */
  take?: ((text: string) => boolean) | undefined
  alone?: boolean
  /** as wide as what it stands in */
  whole?: boolean
  /** somebody has just asked for the field, and writes in it next */
  autoFocus?: boolean
}) {
  const find = useFind(sought, onSeek, take)
  return (
    <SearchField
      aria-label={label}
      placeholder={label}
      autoFocus={autoFocus}
      lead={<SearchIcon aria-hidden {...stylex.props(styles.glyph)} />}
      input={find}
      xstyle={whole ? styles.whole : [styles.field, alone && styles.alone]}
    />
  )
}
