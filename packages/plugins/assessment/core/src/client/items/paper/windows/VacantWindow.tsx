import { useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowUpRightIcon } from 'lucide-react'
import { useList } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { PageLink, usePageAvailable } from '@qualy/web-runtime'
import { Button } from '@qualy/ui/button'
import { Pager } from '@qualy/ui/pager'
import { SearchField } from '@qualy/ui/screen'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useIsMobile } from '@qualy/ui/use-mobile'
import { WorkWindow } from '@qualy/ui/work-window'
import { Marked } from '@qualy/web-table/marked'
import { lacksWords } from '../lacks-words.ts'
import type { VacantStep } from '../dto.ts'
import type { PaperWork } from '../use-paper.ts'
import * as m from '#messages'

// Every unit in which nobody has the role a step of the review asks for: by
// what they belong to at the left, as many as there are at the right a page at
// a time, and the way to where people are appointed.

/** units to a page */
const ROWS = 50
/** as many as are read at once: they need neither a way through them nor a window of its full height */
const FEW = 8
/** the units that belong to nothing this reader is told of */
const NONE = ''

const styles = stylex.create({
  halves: { display: 'flex', minHeight: 0, flexGrow: 1 },
  aside: {
    display: { default: 'block', [breakpoints.phone]: 'none' },
    width: 252,
    flexShrink: 0,
    overflowY: 'auto',
    padding: 10,
    borderInlineEndWidth: 1,
    borderInlineEndStyle: 'solid',
    borderInlineEndColor: tokens.border,
    backgroundColor: tokens.background,
  },
  whole: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    flexDirection: 'column',
    paddingBlock: 9,
    paddingInline: 12,
    borderRadius: 9,
    textAlign: 'start',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  wholeOn: {
    backgroundColor: { default: tokens.surface, ':hover': tokens.surface },
    boxShadow: {
      default: `0 0 0 1px ${tokens.border}`,
      ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}`,
    },
  },
  name: { fontSize: 14, lineHeight: '21px', fontWeight: 500, overflowWrap: 'anywhere' },
  many: { fontSize: 13, lineHeight: '19px', color: tokens.mutedForeground },
  main: { display: 'flex', minWidth: 0, minHeight: 0, flexGrow: 1, flexDirection: 'column' },
  head: {
    display: 'flex',
    flexShrink: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: 16,
    rowGap: 10,
    paddingBlock: 14,
    paddingInline: { default: 24, [breakpoints.phone]: layout.pageGutter },
  },
  title: { margin: 0, fontSize: 15, lineHeight: '22px', fontWeight: 600 },
  says: { margin: 0, fontSize: 13, lineHeight: '20px', color: tokens.mutedForeground },
  search: { width: { default: 220, [breakpoints.phone]: '100%' } },
  list: { minHeight: 0, flexGrow: 1, overflowY: 'auto', overscrollBehaviorY: 'contain' },
  table: { width: '100%', borderCollapse: 'separate', borderSpacing: 0, tableLayout: 'fixed' },
  th: {
    position: 'sticky',
    insetBlockStart: 0,
    zIndex: 1,
    height: 36,
    paddingInline: { default: 24, [breakpoints.phone]: layout.pageGutter },
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    fontSize: 13,
    fontWeight: 600,
    textAlign: 'start',
    backgroundColor: tokens.surfaceInset,
  },
  td: {
    height: 42,
    paddingBlock: 6,
    paddingInline: { default: 24, [breakpoints.phone]: layout.pageGutter },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 14,
    lineHeight: '20px',
    overflowWrap: 'anywhere',
  },
  figure: { width: 108, textAlign: 'end', fontVariantNumeric: 'tabular-nums' },
  above: {
    display: { default: 'table-cell', [breakpoints.phone]: 'none' },
    color: tokens.surfaceMutedForeground,
  },
  under: {
    display: { default: 'none', [breakpoints.phone]: 'block' },
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
  },
  none: {
    paddingBlock: 48,
    textAlign: 'center',
    fontSize: 14,
    color: tokens.mutedForeground,
  },
  pages: {
    flexShrink: 0,
    paddingBlock: 9,
    paddingInline: { default: 24, [breakpoints.phone]: layout.pageGutter },
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  foot: {
    display: 'flex',
    flexShrink: 0,
    flexWrap: { default: 'nowrap', [breakpoints.phone]: 'wrap' },
    alignItems: 'center',
    gap: 10,
    minHeight: 66,
    boxSizing: 'border-box',
    paddingBlock: 12,
    paddingInline: { default: 24, [breakpoints.phone]: layout.pageGutter },
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
  },
  footSays: { flexGrow: 1, flexBasis: { default: 200, [breakpoints.phone]: '100%' } },
  glyph: { width: 15, height: 15 },
})

export function VacantWindow({
  open,
  work,
  step,
  onClose,
}: {
  open: boolean
  work: PaperWork
  step: VacantStep
  onClose: () => void
}) {
  const listed = useList()
  const phone = useIsMobile()
  const [of, setOf] = useState<string | null>(null)
  const [find, setFind] = useState('')
  const [turned, setTurned] = useState(1)
  const mayAppoint = usePageAvailable('assessment/batch-access')
  const { level, roles } = lacksWords(work, step, listed)
  const groups = useMemo(() => {
    const by = new Map<string, { name: string; many: number }>()
    for (const { above } of step.vacant) {
      const id = above?.id ?? NONE
      const was = by.get(id)
      by.set(id, { name: above?.name ?? '', many: (was?.many ?? 0) + 1 })
    }
    return [...by].map(([id, one]) => ({ id, ...one }))
  }, [step])
  const words = find.trim().toLowerCase()
  const shown = step.vacant.filter(({ name, above }) =>
    words === ''
      ? of === null || (above?.id ?? NONE) === of
      : [name, above?.name].some((one) => one?.toLowerCase().includes(words)),
  )
  const pages = Math.max(1, Math.ceil(shown.length / ROWS))
  const page = Math.min(turned, pages)
  const rows = shown.slice((page - 1) * ROWS, page * ROWS)
  const people = shown.reduce((sum, one) => sum + one.people, 0)
  const few = step.vacant.length <= FEW
  const above = groups.some(({ id }) => id !== NONE)
  const pick = (id: string | null) => {
    setOf(id)
    setFind('')
    setTurned(1)
  }
  const whole = (id: string | null, name: string, many: number) => (
    <button
      key={id ?? 'all'}
      type="button"
      aria-pressed={words === '' && of === id}
      onClick={() => pick(id)}
      {...stylex.props(styles.whole, words === '' && of === id && styles.wholeOn)}
    >
      <span {...stylex.props(styles.name)}>{name}</span>
      <span {...stylex.props(styles.many)}>{m.paper_vacantMany({ count: many })}</span>
    </button>
  )
  return (
    <WorkWindow
      open={open}
      testId="vacant-window"
      width={few || !above ? '40rem' : '56rem'}
      fits={few}
      title={m.paper_vacantTitle({ level })}
      onClose={onClose}
    >
      <div {...stylex.props(styles.halves)}>
        {above && !few && (
          <nav aria-label={m.paper_vacantAbove()} {...stylex.props(styles.aside)}>
            {whole(null, m.items_structureStatusAll(), step.vacant.length)}
            {groups.map(({ id, name, many }) => whole(id, name || m.paper_units(), many))}
          </nav>
        )}
        <section {...stylex.props(styles.main)}>
          <div {...stylex.props(styles.head)}>
            <div>
              <h3 {...stylex.props(styles.title)}>
                {m.paper_lacks({ count: shown.length, level, roles })}
              </h3>
              <p {...stylex.props(styles.says)}>{m.paper_vacantPeople({ count: people })}</p>
            </div>
            {!few && (
              <SearchField
                name="vacant-search"
                value={find}
                onChange={(next) => {
                  setFind(next)
                  setTurned(1)
                }}
                label={m.paper_vacantSearch()}
                xstyle={styles.search}
              />
            )}
          </div>
          <div key={`${String(page)}:${of ?? ''}`} {...stylex.props(styles.list)}>
            <table {...stylex.props(styles.table)}>
              <thead>
                <tr>
                  <th scope="col" {...stylex.props(styles.th)}>
                    {level}
                  </th>
                  {above && (
                    <th scope="col" {...stylex.props(styles.th, styles.above)}>
                      {m.paper_vacantAbove()}
                    </th>
                  )}
                  <th scope="col" {...stylex.props(styles.th, styles.figure)}>
                    {m.records_participant()}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((one) => (
                  <tr key={one.id} data-unit={one.id}>
                    <td {...stylex.props(styles.td)}>
                      <Marked text={one.name ?? m.paper_units()} sought={find} />
                      {above && one.above !== null && (
                        <span {...stylex.props(styles.under)}>
                          <Marked text={one.above.name ?? ''} sought={find} />
                        </span>
                      )}
                    </td>
                    {above && (
                      <td {...stylex.props(styles.td, styles.above)}>
                        <Marked text={one.above?.name ?? ''} sought={find} />
                      </td>
                    )}
                    <td {...stylex.props(styles.td, styles.figure)}>
                      {m.queue_many({ count: one.people })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length === 0 && (
              <p role="status" {...stylex.props(styles.none)}>
                {m.paper_vacantNone({ level })}
              </p>
            )}
          </div>
          {pages > 1 && (
            <div {...stylex.props(styles.pages)}>
              <Pager
                page={page}
                pageSize={ROWS}
                total={shown.length}
                label={m.paper_vacantTitle({ level })}
                compact={phone}
                touch={phone}
                onPage={setTurned}
              />
            </div>
          )}
        </section>
      </div>
      <div {...stylex.props(styles.foot)}>
        <span {...stylex.props(styles.says, styles.footSays)}>{m.paper_vacantSays()}</span>
        <Button variant="outline" onClick={onClose}>
          {commonMessages.action_close()}
        </Button>
        {mayAppoint && (
          <Button asChild>
            <PageLink
              page="assessment/batch-access"
              params={{ batchId: work.batchId }}
              search={{ tab: 'duties', state: 'vacant' }}
              target="_blank"
              rel="noreferrer"
            >
              {m.paper_toAccess()}
              <ArrowUpRightIcon aria-hidden {...stylex.props(styles.glyph)} />
            </PageLink>
          </Button>
        )}
      </div>
    </WorkWindow>
  )
}
