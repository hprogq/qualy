import * as stylex from '@stylexjs/stylex'
import { SearchIcon } from 'lucide-react'
import { Input } from '@qualy/ui/input'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { useFind } from '@qualy/web-table/use-find'

const styles = stylex.create({
  field: { width: { default: 232, [breakpoints.phone]: '100%' } },
  glyph: { width: 15, height: 15 },
  input: { height: { default: null, [breakpoints.phone]: 44 } },
})

/** the field that finds a claim by whose it is or by anything that was filed */
export function FindField({
  label,
  placeholder,
  sought,
  onSeek,
}: {
  label: string
  placeholder: string
  sought: string
  onSeek: (words: string) => void
}) {
  const find = useFind(sought, onSeek)
  return (
    <Input
      type="search"
      aria-label={label}
      placeholder={placeholder}
      lead={<SearchIcon aria-hidden {...stylex.props(styles.glyph)} />}
      wrapperXstyle={styles.field}
      className={stylex.props(styles.input).className}
      {...find}
    />
  )
}
