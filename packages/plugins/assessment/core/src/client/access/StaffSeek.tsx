import * as stylex from '@stylexjs/stylex'
import { SearchIcon, XIcon } from 'lucide-react'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { SearchField } from '@qualy/ui/search-field'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { numbersIn } from '@qualy/web-table/numbers'
import { numbersListed } from '../roster/numbers-listed.ts'
import { useFind } from '@qualy/web-table/use-find'
import type { StaffGo } from './use-staff-go.ts'
import type { Staff } from './use-staff.ts'
import * as m from '#messages'

// The field that finds somebody by name or number, a step of review by its
// unit, an act by who did it. A list of numbers pasted into it leaves only the
// people who have those.

const styles = stylex.create({
  field: { width: { default: 270, [breakpoints.phone]: '100%' } },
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

export function StaffSeek({ work, go }: { work: Staff; go: StaffGo }) {
  const { tab, search, numbers } = work.place
  const number = useTerm(authTerms.businessNumber)
  const find = useFind(search, (next) => go.narrow({ q: next }))
  const hint =
    tab === 'duties'
      ? m.access_seekDuties()
      : tab === 'acts'
        ? m.access_seekActs({ number })
        : m.access_seekPeople({ number })
  // a list of numbers is a list of people, wherever it is pasted
  const take = (text: string): boolean => {
    const listed = tab === 'acts' ? [] : numbersIn(text)
    if (listed.length === 0) return false
    const kept = numbersListed(listed)
    if (kept.length < listed.length)
      toast.message(m.people_numbersCut({ count: kept.length, number }))
    go.toList('people', { no: kept.join(',') })
    return true
  }
  const dropNumbers = () => go.narrow({ no: '' })
  const some = tab === 'people' && numbers.length > 0
  return (
    <SearchField
      aria-label={hint}
      placeholder={some ? '' : hint}
      lead={<SearchIcon aria-hidden {...stylex.props(styles.glyph)} />}
      tags={
        some ? (
          <span data-testid="chosen-numbers" {...stylex.props(styles.tag)}>
            {m.people_numbers({ count: numbers.length, number })}
            <button
              type="button"
              aria-label={m.people_dropNumbers({ number })}
              onClick={dropNumbers}
              {...stylex.props(styles.drop)}
            >
              <XIcon aria-hidden {...stylex.props(styles.cross)} />
            </button>
          </span>
        ) : undefined
      }
      input={{
        ...find,
        // the numbers are the whole of what is asked: words look among everybody again
        onChange: (event) => {
          if (some) dropNumbers()
          find.onChange(event)
        },
        onPaste: (event) => {
          if (take(event.clipboardData.getData('text/plain'))) event.preventDefault()
        },
        onKeyDown: (event) => {
          if (event.key === 'Enter' && take(event.currentTarget.value)) event.preventDefault()
        },
      }}
      onDropLast={some ? dropNumbers : undefined}
      xstyle={styles.field}
    />
  )
}
