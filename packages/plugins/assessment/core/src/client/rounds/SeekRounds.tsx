import * as stylex from '@stylexjs/stylex'
import { SearchIcon, XIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { SearchField } from '@qualy/ui/search-field'
import { useFind } from '@qualy/web-table/use-find'
import * as m from '#messages'

const styles = stylex.create({
  whole: { width: '100%' },
  beside: { width: 260 },
  glyph: { width: 15, height: 15 },
})

/** the field the rounds are looked for in by their names, and the key that has it empty again */
export function SeekRounds({
  sought,
  onSeek,
  whole = false,
  autoFocus = false,
}: {
  sought: string
  onSeek: (words: string) => void
  /** as wide as what it stands in */
  whole?: boolean
  autoFocus?: boolean
}) {
  const find = useFind(sought, (words) => onSeek(words.trim()))
  return (
    <SearchField
      aria-label={m.batch_search()}
      placeholder={m.batch_search()}
      autoFocus={autoFocus}
      lead={<SearchIcon aria-hidden {...stylex.props(styles.glyph)} />}
      input={{
        ...find,
        onKeyDown: (event) => {
          if (event.key === 'Escape' && find.value !== '') {
            event.preventDefault()
            onSeek('')
          }
          find.onKeyDown(event)
        },
      }}
      {...(sought === ''
        ? {}
        : {
            end: (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={m.rounds_clear()}
                onClick={() => onSeek('')}
              >
                <XIcon aria-hidden />
              </Button>
            ),
          })}
      xstyle={whole ? styles.whole : styles.beside}
    />
  )
}
