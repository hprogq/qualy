import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon, SearchIcon } from 'lucide-react'
import { authTerms } from '@qualy/auth-contract/terms'
import { useFind } from '@qualy/plugin-assessment/client/round'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { SearchField } from '@qualy/ui/search-field'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { type Somebody, useAnybody } from './use-anybody.ts'
import * as m from '#messages'

// As whom a publication is looked at: anybody in it, found by name or number.

const styles = stylex.create({
  key: {
    display: 'inline-flex',
    minWidth: 0,
    height: { default: 32, [breakpoints.phone]: 44 },
    alignItems: 'center',
    gap: 8,
    paddingInline: '11px 8px',
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: 8,
    whiteSpace: 'nowrap',
    backgroundColor: { default: tokens.surface, ':hover': tokens.surfaceInset },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  name: { fontWeight: 500 },
  quiet: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  number: { marginInlineStart: 'auto', fontVariantNumeric: 'tabular-nums' },
  glyph: { width: 14, height: 14, flexShrink: 0, color: tokens.mutedForeground },
  window: { gap: 0, padding: 0, overflow: 'hidden' },
  find: {
    padding: 8,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  list: { padding: 6 },
  line: {
    display: 'flex',
    width: '100%',
    minHeight: { default: 36, [breakpoints.phone]: 44 },
    alignItems: 'center',
    gap: 10,
    paddingInline: 10,
    borderRadius: 8,
    whiteSpace: 'nowrap',
    textAlign: 'start',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  lineOn: { backgroundColor: tokens.surfaceMuted },
  none: { margin: 0, padding: 12, fontSize: 13, color: tokens.mutedForeground },
})

export function PersonChoice({
  publicationId,
  person,
  onChoose,
}: {
  publicationId: string
  person: Somebody
  onChoose: (person: Somebody) => void
}) {
  const number = useTerm(authTerms.businessNumber)
  const [open, setOpen] = useState(false)
  const [sought, setSought] = useState('')
  const find = useFind(sought, setSought)
  const found = useAnybody(publicationId, sought.trim())
  const people = found.data?.items ?? []
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={m.preview_whom({ name: person.displayName })}
        data-testid="preview-person"
        {...stylex.props(styles.key)}
      >
        <span {...stylex.props(styles.name)}>{person.displayName}</span>
        <span {...stylex.props(styles.quiet)}>{person.unit}</span>
        <ChevronDownIcon aria-hidden {...stylex.props(styles.glyph)} />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        width={320}
        aria-label={m.preview_people()}
        xstyle={styles.window}
      >
        <div {...stylex.props(styles.find)}>
          <SearchField
            aria-label={m.accounts_find()}
            placeholder={m.people_findNumbers({ businessNo: number })}
            lead={<SearchIcon aria-hidden {...stylex.props(styles.glyph)} />}
            input={find}
          />
        </div>
        <div {...stylex.props(styles.list)}>
          {people.length === 0 && !found.isFetching && (
            <p {...stylex.props(styles.none)}>{m.people_none()}</p>
          )}
          {people.map((one) => (
            <button
              key={one.participantId}
              type="button"
              aria-current={one.participantId === person.participantId || undefined}
              onClick={() => {
                setOpen(false)
                setSought('')
                onChoose(one)
              }}
              {...stylex.props(
                styles.line,
                one.participantId === person.participantId && styles.lineOn,
              )}
            >
              <span {...stylex.props(styles.name)}>{one.displayName}</span>
              <span {...stylex.props(styles.quiet)}>{one.unit}</span>
              <span {...stylex.props(styles.quiet, styles.number)}>{one.businessNo}</span>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}
