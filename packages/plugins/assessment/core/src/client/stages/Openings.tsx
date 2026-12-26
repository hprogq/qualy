import * as stylex from '@stylexjs/stylex'
import { CheckIcon, MinusIcon } from 'lucide-react'
import { FolioNotice } from '@qualy/ui/folio'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { OPERATION_GROUPS } from '../phase/operation-words.ts'
import type { Stage } from './plan.ts'
import { opensFiling, scopeSaid } from './scopes.ts'
import type { Stages } from './use-stages.ts'
import { actName, gapSaid } from './words.ts'
import * as m from '#messages'

// What may be done in which stage: an action to a line and a stage to a
// column, ticked where it is open.

/** as many columns as stand side by side; more of them are moved along */
const ABREAST = 13
const NAMES = 212
const NARROW = 58

const styles = stylex.create({
  section: {
    marginBlockStart: 22,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
    paddingBlockEnd: 28,
  },
  named: { display: 'flex', alignItems: 'center', gap: 10 },
  frame: { overflowX: { default: 'visible', [breakpoints.tablet]: 'auto' } },
  table: {
    width: '100%',
    tableLayout: 'fixed',
    borderCollapse: 'separate',
    borderSpacing: 0,
    fontSize: 14,
  },
  least: (width: number) => ({ minWidth: width }),
  title: {
    position: 'sticky',
    zIndex: 4,
    insetBlockStart: 0,
    insetInlineStart: 0,
    boxSizing: 'border-box',
    width: NAMES,
    height: 44,
    paddingBlock: 0,
    paddingInline: '28px 8px',
    textAlign: 'start',
    fontSize: 15,
    fontWeight: 600,
    backgroundColor: tokens.surface,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  head: {
    position: 'sticky',
    zIndex: 3,
    insetBlockStart: 0,
    boxSizing: 'border-box',
    padding: 0,
    backgroundColor: tokens.surface,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  narrow: { width: NARROW },
  headKey: {
    boxSizing: 'border-box',
    width: '100%',
    height: 43,
    paddingBlock: 4,
    paddingInline: 4,
    fontSize: 13,
    lineHeight: '17px',
    fontWeight: 500,
    textAlign: 'center',
    textWrap: 'balance',
    cursor: 'pointer',
    outline: 'none',
    overflow: 'hidden',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  quiet: { color: tokens.mutedForeground },
  // the one in force is seen all the way down
  current: { backgroundColor: `color-mix(in oklab, ${tokens.success} 7%, ${tokens.surface})` },
  edge: { width: 24 },
  group: {
    position: 'sticky',
    zIndex: 2,
    insetInlineStart: 0,
    paddingBlock: '12px 4px',
    paddingInlineStart: 28,
    textAlign: 'start',
    fontSize: 12.5,
    lineHeight: '18px',
    fontWeight: 500,
    color: tokens.mutedForeground,
    backgroundColor: tokens.surface,
  },
  act: {
    position: 'sticky',
    zIndex: 2,
    insetInlineStart: 0,
    boxSizing: 'border-box',
    height: 34,
    paddingBlock: 0,
    paddingInline: '28px 8px',
    textAlign: 'start',
    fontWeight: 400,
    whiteSpace: 'nowrap',
    backgroundColor: tokens.surface,
  },
  scope: { height: 44 },
  cell: { padding: 0, textAlign: 'center' },
  ruled: {
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  tick: {
    display: 'inline-grid',
    boxSizing: 'border-box',
    width: '100%',
    maxWidth: 84,
    height: 28,
    placeItems: 'center',
    verticalAlign: 'middle',
    borderRadius: 7,
    outline: 'none',
    cursor: { default: 'pointer', ':disabled': 'default' },
    backgroundColor: {
      default: 'transparent',
      ':hover:not(:disabled)': tokens.hoverSurface,
    },
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    '--ghost': { default: 0, ':hover:not(:disabled)': 0.3, ':focus-visible': 0.3 },
  },
  fresh: {
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 26%, ${tokens.surface})`,
    color: tokens.warningForeground,
  },
  still: { color: tokens.mutedForeground },
  mark: { width: 17, height: 17, strokeWidth: 2.4 },
  ghost: { opacity: 'var(--ghost)' },
  open: {
    maxWidth: '100%',
    minHeight: 28,
    paddingInline: 6,
    borderRadius: 7,
    fontSize: 13,
    lineHeight: '17px',
    fontVariantNumeric: 'tabular-nums',
    cursor: 'pointer',
    outline: 'none',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
})

/** whether something is open in a stage, and how that is turned */
function Tick({ work, stage, code }: { work: Stages; stage: Stage; code: string }) {
  const on = stage.opens.includes(code)
  const was = work.kept.find(({ id }) => id === stage.id)!.opens.includes(code)
  const still = stage.standing === 'over' || !work.may
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={m.stages_opensIn({ stage: stage.name, act: actName(code) })}
      disabled={still}
      onClick={() =>
        work.put(stage.id, {
          opens: on ? stage.opens.filter((one) => one !== code) : [...stage.opens, code],
        })
      }
      {...stylex.props(styles.tick, on !== was && styles.fresh, still && styles.still)}
    >
      {on ? (
        <CheckIcon aria-hidden {...stylex.props(styles.mark)} />
      ) : on !== was ? (
        <MinusIcon aria-hidden {...stylex.props(styles.mark)} />
      ) : (
        <CheckIcon aria-hidden {...stylex.props(styles.mark, styles.ghost)} />
      )}
    </button>
  )
}

export function Openings({ work, onOpen }: { work: Stages; onOpen: (id: string) => void }) {
  const { stages, gaps } = work
  const many = stages.length > ABREAST
  const ground = (stage: Stage) => stage.standing === 'now' && styles.current
  return (
    <section aria-label={m.stages_openings()} {...stylex.props(styles.section)}>
      <div {...stylex.props(many && styles.frame)}>
        <table
          aria-label={m.stages_openingsTable()}
          {...stylex.props(styles.table, many && styles.least(NAMES + stages.length * NARROW + 24))}
        >
          <thead>
            <tr>
              <th scope="col" aria-label={m.stages_openings()} {...stylex.props(styles.title)}>
                <span {...stylex.props(styles.named)}>
                  {m.stages_openings()}
                  <FolioNotice
                    label={m.stages_gapsMany({ count: gaps.length })}
                    notices={gaps.map((gap) => ({
                      key: `${gap.stage}:${gap.opens}`,
                      says: gapSaid(gap),
                    }))}
                  />
                </span>
              </th>
              {stages.map((stage) => (
                <th
                  key={stage.id}
                  scope="col"
                  {...stylex.props(styles.head, many && styles.narrow, ground(stage))}
                >
                  <button
                    type="button"
                    onClick={() => onOpen(stage.id)}
                    {...stylex.props(styles.headKey, stage.standing === 'over' && styles.quiet)}
                  >
                    {stage.name}
                  </button>
                </th>
              ))}
              <th aria-hidden {...stylex.props(styles.head, styles.edge)} />
            </tr>
          </thead>
          {OPERATION_GROUPS.map(({ key, name, codes }) => (
            <tbody key={key}>
              <tr>
                <th scope="rowgroup" {...stylex.props(styles.group)}>
                  {name()}
                </th>
                {stages.map((stage) => (
                  <td key={stage.id} {...stylex.props(styles.cell, ground(stage))} />
                ))}
                <td />
              </tr>
              {codes.map((code) => (
                <tr key={code} data-act={code}>
                  <th scope="row" {...stylex.props(styles.act, styles.ruled)}>
                    {actName(code)}
                  </th>
                  {stages.map((stage) => (
                    <td key={stage.id} {...stylex.props(styles.cell, styles.ruled, ground(stage))}>
                      <Tick work={work} stage={stage} code={code} />
                    </td>
                  ))}
                  <td {...stylex.props(styles.ruled)} />
                </tr>
              ))}
            </tbody>
          ))}
          <tbody>
            <tr>
              <th scope="row" {...stylex.props(styles.act, styles.scope)}>
                {m.stages_scope()}
              </th>
              {stages.map((stage) => (
                <td key={stage.id} {...stylex.props(styles.cell, ground(stage))}>
                  {opensFiling(stage) && (
                    <button
                      type="button"
                      aria-label={m.stages_scopeOf({ stage: stage.name, scope: scopeSaid(stage) })}
                      onClick={() => onOpen(stage.id)}
                      {...stylex.props(
                        styles.open,
                        stage.items.length === 0 && stage.admits === null && styles.quiet,
                      )}
                    >
                      {scopeSaid(stage)}
                    </button>
                  )}
                </td>
              ))}
              <td />
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  )
}
