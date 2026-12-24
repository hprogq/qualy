import * as stylex from '@stylexjs/stylex'
import { SearchIcon } from 'lucide-react'
import { Input } from '@qualy/ui/input'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'

const styles = stylex.create({
  searchOpenSeat: { minWidth: 0, flexGrow: 1 },
  // at the end of the list's own row, whatever else the row holds
  searchSeat: {
    width: { default: 260, [breakpoints.tablet]: 200 },
    flexShrink: 0,
    marginInlineStart: 'auto',
  },
  searchGlyph: {
    width: 16,
    height: 16,
    color: tokens.mutedForeground,
  },
})

/** the search, opened into the title's row on a phone or in the list's own row */
export function SearchBox({
  value,
  onChange,
  inRow = false,
}: {
  value: string
  onChange: (value: string) => void
  inRow?: boolean
}) {
  return (
    <Input
      name="batches-search"
      value={value}
      autoFocus={inRow}
      placeholder={m.batch_search()}
      aria-label={m.batch_search()}
      onChange={(event) => onChange(event.target.value)}
      lead={<SearchIcon aria-hidden className={stylex.props(styles.searchGlyph).className} />}
      wrapperXstyle={inRow ? styles.searchOpenSeat : styles.searchSeat}
    />
  )
}
