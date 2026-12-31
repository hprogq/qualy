import * as stylex from '@stylexjs/stylex'
import { useList } from '@qualy/web-i18n'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Ask } from './asks.ts'
import type { Due } from './dues.ts'
import type { PaperWork } from './use-paper.ts'
import { lacksWords } from './lacks-words.ts'
import * as m from '#messages'

// What waits for somebody to see to it, each once for all the questions it
// touches, and a press away which units or people it is about.

const styles = stylex.create({
  list: {
    margin: 0,
    paddingBlock: '4px 28px',
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
    listStyle: 'none',
  },
  seat: {
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  line: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: { default: 58, [breakpoints.phone]: 68 },
    alignItems: 'center',
    gap: 14,
    paddingBlock: 9,
    borderRadius: 6,
    textAlign: 'start',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  mark: {
    display: 'grid',
    width: 20,
    height: 20,
    flexShrink: 0,
    placeItems: 'center',
    borderRadius: '50%',
    boxShadow: `inset 0 0 0 2.5px ${marks.due}`,
    fontSize: 11.5,
    lineHeight: 1,
    fontWeight: 700,
    color: tokens.warningForeground,
  },
  words: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexDirection: { default: 'row', [breakpoints.phone]: 'column' },
    flexWrap: { default: 'wrap', [breakpoints.phone]: 'nowrap' },
    alignItems: { default: 'baseline', [breakpoints.phone]: 'stretch' },
    columnGap: 12,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
  },
  what: { fontWeight: 600 },
  of: { fontSize: 13.5, color: tokens.mutedForeground },
  see: {
    flexShrink: 0,
    height: 32,
    paddingInline: 14,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: 9,
    fontSize: 14,
    lineHeight: '30px',
    fontWeight: 500,
    backgroundColor: {
      default: 'transparent',
      [stylex.when.ancestor(':hover')]: tokens.hoverSurface,
    },
  },
})

const saysOf = (
  work: PaperWork,
  due: Due,
  listed: (names: readonly string[]) => string,
): { readonly what: string; readonly of: string } => {
  switch (due.kind) {
    case 'vacant':
      return {
        what: m.paper_lacks({
          count: due.step.vacant.length,
          ...lacksWords(work, due.step, listed),
        }),
        of: m.paper_touches({ count: due.questions }),
      }
    case 'stranded':
      return {
        what: (due.route === 'normal' ? m.paper_cannotSubmit : m.paper_cannotAppeal)({
          count: due.people,
        }),
        of: m.paper_touches({ count: due.questions }),
      }
    case 'waiting':
      return {
        what: m.paper_waits({ count: due.claims }),
        of: m.paper_waitsAt({ count: due.units }),
      }
  }
}

export function DuePart({ work, ask }: { work: PaperWork; ask: Ask }) {
  const listed = useList()
  const open = (due: Due) =>
    ask(
      due.kind === 'vacant'
        ? { kind: 'vacant', step: due.step }
        : due.kind === 'stranded'
          ? { kind: 'stranded', route: due.route }
          : { kind: 'waiting' },
    )
  return (
    <ul data-testid="paper-dues" {...stylex.props(styles.list)}>
      {work.dues.map((due) => {
        const says = saysOf(work, due, listed)
        return (
          <li key={due.key} data-enters="" data-due={due.kind} {...stylex.props(styles.seat)}>
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={() => open(due)}
              {...stylex.props(stylex.defaultMarker(), styles.line)}
            >
              <span aria-hidden {...stylex.props(styles.mark)}>
                !
              </span>
              <span {...stylex.props(styles.words)}>
                <span {...stylex.props(styles.what)}>{says.what}</span>
                <span {...stylex.props(styles.of)}>{says.of}</span>
              </span>
              <span {...stylex.props(styles.see)}>{m.paper_see()}</span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
