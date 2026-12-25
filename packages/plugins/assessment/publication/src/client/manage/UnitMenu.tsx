import { useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon, SearchIcon } from 'lucide-react'
import { useFind } from '@qualy/plugin-assessment/client/round'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { SearchField } from '@qualy/ui/search-field'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { publicationApi, type PublicationUnit } from '../api.ts'
import * as m from '#messages'

// Which unit the results are of: the whole round, or any unit of it, with how
// many people it has and, once they can look, how many have not.

const styles = stylex.create({
  key: {
    display: 'inline-flex',
    maxWidth: '100%',
    height: 30,
    alignItems: 'center',
    gap: 7,
    marginInlineStart: -8,
    paddingInline: '8px 6px',
    borderRadius: 8,
    fontSize: 18,
    fontWeight: 600,
    letterSpacing: '-0.01em',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  keyOpen: { backgroundColor: tokens.surfaceMuted },
  // the one key across a phone
  wide: {
    boxSizing: 'border-box',
    width: '100%',
    height: 'auto',
    minHeight: 50,
    gap: 10,
    marginInlineStart: 0,
    paddingInline: '14px 12px',
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: 12,
    fontSize: 15,
    letterSpacing: 'normal',
    textAlign: 'start',
    backgroundColor: tokens.surface,
  },
  name: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  many: {
    marginInlineStart: 'auto',
    flexShrink: 0,
    fontSize: 13,
    fontWeight: 400,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  glyph: { width: 16, height: 16, flexShrink: 0, color: tokens.mutedForeground },
  window: { gap: 0, padding: 0, overflow: 'hidden' },
  find: {
    padding: 8,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  seek: { width: 14, height: 14 },
  list: { maxHeight: 312, overflowY: 'auto', overscrollBehavior: 'contain', padding: 6 },
  line: {
    boxSizing: 'border-box',
    display: 'flex',
    width: '100%',
    minHeight: { default: 36, [breakpoints.phone]: 44 },
    alignItems: 'center',
    gap: 10,
    paddingBlock: 6,
    paddingInlineEnd: 10,
    borderRadius: 8,
    textAlign: 'start',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  lineOn: {
    fontWeight: 600,
    backgroundColor: { default: tokens.surfaceMuted, ':hover': tokens.surfaceMuted },
  },
  inset: (depth: number) => ({ paddingInlineStart: 10 + Math.min(depth, 9) * 18 }),
  words: { minWidth: 0, overflowWrap: 'anywhere', lineHeight: '19px' },
  unseen: {
    flexShrink: 0,
    marginInlineStart: 'auto',
    fontSize: 13,
    fontWeight: 400,
    color: tokens.warningForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  size: {
    minWidth: 52,
    flexShrink: 0,
    fontSize: 13,
    fontWeight: 400,
    textAlign: 'end',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  alone: { marginInlineStart: 'auto' },
  none: { margin: 0, padding: 12, fontSize: 13, color: tokens.mutedForeground },
})

interface Line {
  readonly id: string
  readonly name: string
  readonly depth: number
  readonly people: number
  readonly unseen: number | null
}

/** the units as the lines of their tree, in the order they come in */
const linesOf = (units: readonly PublicationUnit[]): readonly Line[] => {
  const depths = new Map<string, number>()
  return units.map(({ id, name, parentId, people, unseen }) => {
    const depth = parentId === null ? 0 : (depths.get(parentId) ?? -1) + 1
    depths.set(id, depth)
    return { id, name, depth, people, unseen }
  })
}

export function UnitMenu({
  publicationId,
  units,
  all,
  people,
  unseen,
  chosen,
  name,
  onChoose,
  wide = false,
}: {
  publicationId: string
  /** as many of them as a menu holds */
  units: readonly PublicationUnit[]
  /** these are all there are; past that the others are found by name */
  all: boolean
  people: number
  unseen: number | null
  chosen: string
  /** what the chosen one is called */
  name: string
  onChoose: (unit: string) => void
  wide?: boolean
}) {
  const query = useApiQuery(publicationApi).assessmentPublication
  const [open, setOpen] = useState(false)
  const [sought, setSought] = useState('')
  const find = useFind(sought, setSought)
  const words = sought.trim().toLocaleLowerCase()
  const asked = useQuery({
    ...query.listPublicationUnits.queryOptions({
      params: { publicationId },
      query: { q: words },
    }),
    enabled: open && !all && words !== '',
    placeholderData: (previous) => previous,
  })
  const lines = useMemo(() => linesOf(units), [units])
  const found =
    words === ''
      ? null
      : all
        ? lines.filter((line) => line.name.toLocaleLowerCase().includes(words))
        : (asked.data?.units ?? []).map((unit) => ({ ...unit, depth: 0 }))
  const choose = (unit: string) => {
    setOpen(false)
    setSought('')
    onChoose(unit)
  }
  const line = (one: Line, inset: number) => (
    <button
      key={one.id}
      type="button"
      data-unit={one.id}
      aria-current={one.id === chosen || undefined}
      onClick={() => choose(one.id)}
      {...stylex.props(styles.line, styles.inset(inset), one.id === chosen && styles.lineOn)}
    >
      <span {...stylex.props(styles.words)}>{one.name}</span>
      {one.unseen !== null && one.unseen > 0 && (
        <span {...stylex.props(styles.unseen)}>{m.seen_no({ count: one.unseen })}</span>
      )}
      <span
        {...stylex.props(styles.size, (one.unseen === null || one.unseen === 0) && styles.alone)}
      >
        {m.units_people({ count: one.people })}
      </span>
    </button>
  )
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={m.units_choose({ name })}
        data-testid="unit-menu"
        {...stylex.props(styles.key, open && styles.keyOpen, wide && styles.wide)}
      >
        <span {...stylex.props(styles.name)}>{name}</span>
        {wide && <span {...stylex.props(styles.many)}>{m.units_people({ count: people })}</span>}
        <ChevronDownIcon aria-hidden {...stylex.props(styles.glyph)} />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        width={wide ? 'target' : 352}
        aria-label={m.people_unit()}
        fitViewport
        xstyle={styles.window}
      >
        <div {...stylex.props(styles.find)}>
          <SearchField
            aria-label={m.level_find()}
            placeholder={m.level_find()}
            lead={<SearchIcon aria-hidden {...stylex.props(styles.seek)} />}
            input={find}
          />
        </div>
        <div {...stylex.props(styles.list)}>
          {found === null ? (
            <>
              {line({ id: '', name: m.level_all(), depth: 0, people, unseen }, 0)}
              {lines.map((one) => line(one, one.depth))}
            </>
          ) : found.length === 0 && !asked.isFetching ? (
            <p {...stylex.props(styles.none)}>{m.level_none()}</p>
          ) : (
            found.map((one) => line(one, 0))
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
