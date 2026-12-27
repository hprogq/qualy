import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { Nothing } from '@qualy/ui/nothing'
import { Room } from '@qualy/ui/room'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ChevronRightIcon, TriangleAlertIcon, XIcon } from 'lucide-react'
import type { SourceProblem } from '../code/editor-session.ts'
import type { Compilation } from '../language/use-compilation.ts'
import { compileStateOf, compileWords } from './compile-state.ts'
import { workbenchStyles as w } from './workbench-styles.ts'
import * as m from '#messages'

// What the compiler finds wrong, a line to each and every line the way to the
// place it is about; and where it finds nothing, that it does.

const styles = stylex.create({
  scroll: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexDirection: 'column',
    overflowY: 'auto',
  },
  list: { margin: 0, paddingBlock: '4px 14px', paddingInline: 0, listStyle: 'none' },
  problem: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: { default: 44, [breakpoints.phone]: 52 },
    alignItems: 'center',
    gap: 12,
    paddingBlock: 8,
    paddingInline: { default: 28, [breakpoints.phone]: 16 },
    borderWidth: 0,
    backgroundColor: {
      default: 'transparent',
      ':hover:not(:disabled)': tokens.surfaceInset,
    },
    font: 'inherit',
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    color: 'inherit',
    textAlign: 'start',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: { default: 'pointer', ':disabled': 'default' },
  },
  mark: { flexShrink: 0, color: tokens.danger },
  warning: { color: tokens.warningForeground },
  place: {
    minWidth: 50,
    flexShrink: 0,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
  words: { minWidth: 0, flexGrow: 1, overflowWrap: 'anywhere', whiteSpace: 'pre-line' },
  code: { marginInlineStart: 8, fontSize: 12.5, color: tokens.mutedForeground },
  onward: { flexShrink: 0, color: tokens.mutedForeground },
})

/** what stands between backticks is a word of the source, and looks like one */
const Said = ({ words }: { readonly words: string }) =>
  words.split(/`([^`\n]+)`/).map((part, index) =>
    index % 2 === 0 ? (
      part
    ) : (
      <code key={index} {...stylex.props(w.code)}>
        {part}
      </code>
    ),
  )

export function ProblemList({
  compilation,
  problems,
  phone = false,
  onPlace,
}: {
  readonly compilation: Compilation
  readonly problems: readonly SourceProblem[]
  readonly phone?: boolean
  /** goes to a place in the source; left out where there is none to go to */
  readonly onPlace?:
    | ((place: { readonly line: number; readonly column: number }) => void)
    | undefined
}) {
  const state = compileStateOf(compilation)
  const nothing =
    state === 'passed' ? (
      <Nothing state="clear" small fills title={m.problems_none()} />
    ) : state === 'working' ? (
      <Nothing state="working" small fills title={compileWords(compilation)} />
    ) : (
      <Nothing
        small
        fills
        title={compileWords(compilation)}
        {...(state === 'blank' ? { says: m.problems_blank() } : {})}
      >
        {compilation.state === 'unavailable' && (
          <Button variant="outline" size="sm" onClick={compilation.retry}>
            {m.review_retry()}
          </Button>
        )}
      </Nothing>
    )
  return (
    <div data-testid="formula-problems" data-state={state} {...stylex.props(styles.scroll)}>
      {problems.length > 0 ? (
        <ul {...stylex.props(styles.list)}>
          {problems.map(({ severity, at, words, code }, index) => (
            <li key={index}>
              <button
                type="button"
                data-testid="formula-problem"
                data-severity={severity}
                disabled={at === null || onPlace === undefined}
                onClick={() => {
                  if (at !== null) onPlace?.(at)
                }}
                {...stylex.props(styles.problem)}
              >
                {severity === 'error' ? (
                  <XIcon size={16} strokeWidth={2.6} aria-hidden {...stylex.props(styles.mark)} />
                ) : (
                  <TriangleAlertIcon
                    size={15}
                    aria-hidden
                    {...stylex.props(styles.mark, styles.warning)}
                  />
                )}
                {at !== null && (
                  <span {...stylex.props(styles.place)}>{m.problems_line({ line: at.line })}</span>
                )}
                <span {...stylex.props(styles.words)}>
                  <Said words={words} />
                  {code !== undefined && (
                    <span {...stylex.props(w.code, styles.code)}>[{code}]</span>
                  )}
                </span>
                {phone && at !== null && onPlace !== undefined && (
                  <ChevronRightIcon size={16} aria-hidden {...stylex.props(styles.onward)} />
                )}
              </button>
            </li>
          ))}
        </ul>
      ) : phone ? (
        nothing
      ) : (
        <Room>{nothing}</Room>
      )}
    </div>
  )
}
