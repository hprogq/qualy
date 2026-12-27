import { useEffect, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { SearchIcon, XIcon } from 'lucide-react'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { SearchField } from '@qualy/ui/search-field'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { useFind } from '@qualy/web-table/use-find'
import type { TableMoves } from '@qualy/web-table/use-place'
import { numbersIn } from '@qualy/web-table/numbers'
import { numbersListed } from './numbers-listed.ts'
import type { RosterGo } from './use-roster-go.ts'
import type { Roster } from './use-roster.ts'
import * as m from '#messages'

// The field that finds people by name, number or unit. Enter opens the first
// of them, and a list of numbers pasted into it - out of a spreadsheet, a mail
// - leaves only the people who have those.

const styles = stylex.create({
  field: { width: { default: 292, [breakpoints.phone]: '100%' } },
  glyph: { width: 15, height: 15 },
  tag: {
    display: 'inline-flex',
    height: { default: 26, [breakpoints.phone]: 32 },
    flexShrink: 0,
    alignItems: 'center',
    gap: 4,
    paddingInlineStart: 8,
    borderRadius: 6,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    fontWeight: 500,
    whiteSpace: 'nowrap',
    backgroundColor: tokens.surfaceInset,
  },
  drop: {
    display: 'grid',
    width: { default: 24, [breakpoints.phone]: 32 },
    height: { default: 24, [breakpoints.phone]: 30 },
    flexShrink: 0,
    placeItems: 'center',
    borderRadius: 6,
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  cross: { width: 12, height: 12 },
})

export function RosterSeek({
  work,
  go,
  moves,
  onOpen,
}: {
  work: Roster
  go: RosterGo
  moves: TableMoves
  onOpen: (personId: string) => void
}) {
  const { place, people } = work
  const { numbers, table } = place
  const numberName = useTerm(authTerms.businessNumber)
  const find = useFind(table.search, (search) => moves.go({ search }))
  const typed = find.value.trim()
  // Enter is a word to what was typed when it was pressed. The list of it may
  // still be on its way; whoever types on meanwhile asks for something else.
  const [pressed, setPressed] = useState<string | null>(null)
  const settled =
    table.search.trim() === typed && !people.isPlaceholderData && people.data !== undefined
  useEffect(() => {
    if (pressed === null) return
    if (pressed !== typed) setPressed(null)
    else if (settled) {
      setPressed(null)
      const first = people.data?.firstId
      if (first != null) onOpen(first)
    }
  }, [pressed, typed, settled, people.data, onOpen])
  const take = (text: string): boolean => {
    const listed = numbersIn(text)
    if (listed.length === 0) return false
    const kept = numbersListed(listed)
    if (kept.length < listed.length)
      toast.message(m.people_numbersCut({ count: kept.length, number: numberName }))
    go.toNumbers(kept)
    return true
  }
  const dropNumbers = () => go.update({ no: '', page: '' }, { history: 'replace' })
  return (
    <SearchField
      aria-label={m.people_find()}
      placeholder={
        numbers.length > 0 ? m.people_findWithin() : m.people_findHint({ number: numberName })
      }
      lead={<SearchIcon aria-hidden {...stylex.props(styles.glyph)} />}
      tags={
        numbers.length === 0 ? undefined : (
          <span data-testid="chosen-numbers" {...stylex.props(styles.tag)}>
            {m.people_numbers({ count: numbers.length, number: numberName })}
            <button
              type="button"
              aria-label={m.people_dropNumbers({ number: numberName })}
              onClick={dropNumbers}
              {...stylex.props(styles.drop)}
            >
              <XIcon aria-hidden {...stylex.props(styles.cross)} />
            </button>
          </span>
        )
      }
      input={{
        ...find,
        onPaste: (event) => {
          if (take(event.clipboardData.getData('text/plain'))) event.preventDefault()
        },
        onKeyDown: (event) => {
          if (event.key !== 'Enter' || typed === '') return
          event.preventDefault()
          if (!take(typed)) setPressed(typed)
        },
      }}
      onDropLast={numbers.length === 0 ? undefined : dropNumbers}
      xstyle={styles.field}
    />
  )
}
