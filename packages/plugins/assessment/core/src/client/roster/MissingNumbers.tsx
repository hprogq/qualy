import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon } from 'lucide-react'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { Button } from '@qualy/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '@qualy/web-runtime/when'
import type { PeopleDto } from './use-roster.ts'
import * as m from '#messages'

// The numbers of a pasted list nobody on the roster has: each with what is
// known of it, and the way to add whoever could be.

const styles = stylex.create({
  key: {
    height: { default: 28, [breakpoints.phone]: 44 },
    gap: 4,
    paddingInline: 8,
    fontSize: 13,
    fontWeight: 500,
    color: tokens.warningForeground,
  },
  glyph: { width: 13, height: 13 },
  window: { gap: 0, padding: 0, overflow: 'hidden' },
  list: {
    maxHeight: 320,
    margin: 0,
    paddingBlock: 6,
    paddingInline: 16,
    listStyle: 'none',
    overflowY: 'auto',
    overscrollBehavior: 'contain',
  },
  one: {
    paddingBlock: 8,
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 14,
    lineHeight: '20px',
  },
  number: { fontWeight: 500, fontVariantNumeric: 'tabular-nums' },
  name: { marginInlineStart: 10 },
  why: { fontSize: 13, color: tokens.mutedForeground },
  foot: {
    padding: 8,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  add: { width: '100%' },
})

export function MissingNumbers({
  missing,
  onAdd,
}: {
  missing: PeopleDto['missing']
  /** opens the dialog that adds people on these numbers; none for a reader who adds nobody */
  onAdd: ((numbers: readonly string[]) => void) | undefined
}) {
  const [open, setOpen] = useState(false)
  const numberName = useTerm(authTerms.businessNumber)
  const when = useWhen()
  if (missing.length === 0) return null
  const why = ({ removedAt, unitName }: PeopleDto['missing'][number]) =>
    removedAt !== null
      ? m.people_missingRemoved({ at: when.day(Date.parse(removedAt)) })
      : unitName !== null
        ? m.people_missingOff({ unit: unitName })
        : m.people_missingNone({ number: numberName })
  // whoever has a name here stands somewhere this reader may add people from
  const known = missing.filter(({ name }) => name !== null).map(({ number }) => number)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          data-testid="missing-numbers"
          className={stylex.props(styles.key).className}
        >
          {m.people_missing({ count: missing.length })}
          <ChevronDownIcon aria-hidden {...stylex.props(styles.glyph)} />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        aria-label={m.people_missingTitle({ number: numberName })}
        align="end"
        width={320}
        fitViewport
        xstyle={styles.window}
      >
        <ul {...stylex.props(styles.list)}>
          {missing.map((one) => (
            <li key={one.number} {...stylex.props(styles.one)}>
              <span {...stylex.props(styles.number)}>{one.number}</span>
              {one.name !== null && <span {...stylex.props(styles.name)}>{one.name}</span>}
              <div {...stylex.props(styles.why)}>{why(one)}</div>
            </li>
          ))}
        </ul>
        {onAdd !== undefined && known.length > 0 && (
          <div {...stylex.props(styles.foot)}>
            <Button
              variant="ghost"
              onClick={() => {
                setOpen(false)
                onAdd(known)
              }}
              className={stylex.props(styles.add).className}
            >
              {m.people_missingAdd()}
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
