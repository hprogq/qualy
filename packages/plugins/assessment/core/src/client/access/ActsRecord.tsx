import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useActSaid } from './act-words.ts'
import type { ActDto } from './dto.ts'
import * as m from '#messages'

// What was done about somebody, or at a step of review, the latest first,
// down one line.

const styles = stylex.create({
  title: { margin: 0, fontSize: 13, lineHeight: '20px', fontWeight: 600 },
  list: { margin: 0, marginBlockStart: 10, padding: 0, listStyle: 'none' },
  act: { position: 'relative', paddingBlockEnd: 16, paddingInlineStart: 24 },
  thread: {
    position: 'absolute',
    insetInlineStart: 4.25,
    insetBlockStart: 14,
    insetBlockEnd: -7,
    width: 1.5,
    backgroundColor: tokens.border,
  },
  dot: {
    boxSizing: 'border-box',
    position: 'absolute',
    insetInlineStart: 0,
    insetBlockStart: 6,
    width: 10,
    height: 10,
    borderRadius: '50%',
    borderWidth: 2,
    borderStyle: 'solid',
    borderColor: `color-mix(in oklab, ${tokens.foreground} 28%, transparent)`,
    backgroundColor: tokens.background,
  },
  dotNow: { borderColor: tokens.foreground, backgroundColor: tokens.foreground },
  line: { display: 'flex', alignItems: 'baseline', gap: 10 },
  did: { fontWeight: 500 },
  at: {
    flexShrink: 0,
    marginInlineStart: 'auto',
    fontSize: 12.5,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  by: {
    display: 'flex',
    columnGap: 10,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
  who: { flexShrink: 0 },
  why: { minWidth: 0, overflowWrap: 'anywhere', textWrap: 'var(--q-tidy-wrap)' },
})

export function ActsRecord({
  acts,
  named = false,
}: {
  acts: readonly ActDto[]
  /** whom each was about is said as well: they are of several people */
  named?: boolean
}) {
  const said = useActSaid()
  if (acts.length === 0) return null
  return (
    <section data-testid="acts-record">
      <h3 {...stylex.props(styles.title)}>{m.access_tabActs()}</h3>
      <ol {...stylex.props(styles.list)}>
        {acts.map((act, at) => {
          const told = said(act)
          const words = [named ? told.brief : told.main, act.note ?? '']
            .filter((one) => one !== '')
            .join(m.records_comma())
          return (
            <li key={act.id} data-act={act.kind} {...stylex.props(styles.act)}>
              {at < acts.length - 1 && <span aria-hidden {...stylex.props(styles.thread)} />}
              <span aria-hidden {...stylex.props(styles.dot, at === 0 && styles.dotNow)} />
              <div {...stylex.props(styles.line)}>
                <span {...stylex.props(styles.did)}>{told.name}</span>
                <span {...stylex.props(styles.at)}>{told.at}</span>
              </div>
              <div {...stylex.props(styles.by)}>
                <span {...stylex.props(styles.who)}>{told.by}</span>
                {words !== '' && <span {...stylex.props(styles.why)}>{words}</span>}
              </div>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
