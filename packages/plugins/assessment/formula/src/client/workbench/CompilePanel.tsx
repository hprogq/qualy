import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Button } from '@qualy/ui/button'
import { Spinner } from '@qualy/ui/spinner'
import { toast } from '@qualy/ui/toast'
import { CircleCheckIcon, CopyIcon } from 'lucide-react'
import type { Compilation } from '../language/use-compilation.ts'
import type { SourceProblem } from '../code/editor-session.ts'
import { compileStateOf, compileTone, compileWords, type CompileState } from './compile-state.ts'
import { ToneDot } from './workbench-parts.tsx'
import { workbenchStyles as w } from './workbench-styles.ts'
import * as m from '#messages'

// What the compiler makes of a source: that it compiles, or what stands in its
// way, a line for each thing it found and each a way to the place it is about.

const styles = stylex.create({
  diagnosticRow: {
    cursor: 'pointer',
    backgroundColor: { default: null, ':hover': tokens.surfaceInset },
  },
  middle: { verticalAlign: 'middle' },
  iconAction: {
    display: 'inline-flex',
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 0,
    borderRadius: 6,
    padding: 0,
    backgroundColor: { default: 'transparent', ':hover': tokens.surfaceMuted },
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    cursor: 'pointer',
  },
  stateLine: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    margin: 0,
    paddingBlock: 12,
    paddingInline: 16,
    fontSize: 13,
  },
  failTitle: { fontWeight: 500, color: tokens.danger },
  failCount: { fontSize: 12, color: tokens.mutedForeground },
})

const placeWords = ({ at }: SourceProblem): string =>
  at === null ? '' : `${String(at.line)}:${String(at.column)}`

const copy = (text: string) => {
  void navigator.clipboard
    ?.writeText(text)
    .then(() => toast.success(m.release_copied()))
    .catch(() => toast.error(m.release_copyFailed()))
}

export function CopyProblems({ problems }: { readonly problems: readonly SourceProblem[] }) {
  if (problems.length === 0) return null
  return (
    <Button
      variant="ghost"
      size="xs"
      data-testid="formula-diagnostics-copy-all"
      onClick={() =>
        copy(problems.map((one) => `${placeWords(one)} ${one.words}`.trim()).join('\n'))
      }
    >
      <CopyIcon aria-hidden />
      {m.editor_copyAll()}
    </Button>
  )
}

export function CompilePanel({
  compilation,
  problems,
  onPlace,
  afloat = false,
}: {
  readonly compilation: Compilation
  readonly problems: readonly SourceProblem[]
  /** takes the reader to a place in the source */
  readonly onPlace: (place: { readonly line: number; readonly column: number }) => void
  /** something floats over the foot of the page, which the last line has to clear */
  readonly afloat?: boolean
}) {
  const state = compileStateOf(compilation)
  const verdict = (() => {
    switch (state) {
      case 'blank':
        return <span {...stylex.props(w.verdictQuiet)}>{compileWords(compilation)}</span>
      case 'working':
        return (
          <>
            <Spinner aria-hidden xstyle={w.verdictSpinner} />
            <span {...stylex.props(w.verdictQuiet)}>{compileWords(compilation)}</span>
          </>
        )
      case 'unavailable':
        return (
          <>
            <span {...stylex.props(w.verdictQuiet)}>{compileWords(compilation)}</span>
            {compilation.state === 'unavailable' ? (
              <Button variant="outline" size="xs" onClick={compilation.retry}>
                {m.review_retry()}
              </Button>
            ) : null}
          </>
        )
      case 'passed':
        return problems.length > 0 ? null : (
          <>
            <CircleCheckIcon size={30} aria-hidden {...stylex.props(w.verdictGood)} />
            <span {...stylex.props(w.verdictWords)}>{compileWords(compilation)}</span>
          </>
        )
      case 'failed':
        return null
    }
  })()
  return (
    <div
      data-testid="formula-compile-state"
      data-state={state}
      {...stylex.props(w.panelScroll, afloat && w.reviewScroll)}
    >
      {verdict !== null ? (
        <div {...(state === 'working' ? { role: 'status' } : {})} {...stylex.props(w.verdictBlock)}>
          {verdict}
        </div>
      ) : (
        <>
          <p {...stylex.props(styles.stateLine)}>
            <ToneDot tone={compileTone(state)} />
            {state === 'failed' ? (
              <span {...stylex.props(styles.failTitle)}>{m.editor_compileFailed()}</span>
            ) : (
              <span>{m.editor_compileReady()}</span>
            )}
            <span {...stylex.props(styles.failCount)}>
              {(state === 'failed' ? m.editor_compileFindings : m.compile_warnings)({
                count: problems.filter(isErrorIn(state)).length,
              })}
            </span>
          </p>
          <table {...stylex.props(w.reportTable)} data-testid="formula-diagnostics">
            <tbody>
              {problems.map((problem, index) => {
                const { at } = problem
                return (
                  // the whole line is the way to the place it names
                  <tr
                    key={index}
                    data-testid="formula-diagnostic"
                    data-severity={problem.severity}
                    {...(at === null
                      ? {}
                      : { title: m.editor_jumpToLine(), onClick: () => onPlace(at) })}
                    {...stylex.props(at !== null && styles.diagnosticRow)}
                  >
                    <td {...stylex.props(w.reportCell, w.fit, styles.middle)}>
                      <ToneDot tone={problem.severity === 'error' ? 'bad' : 'warn'} />
                    </td>
                    <td {...stylex.props(w.reportCell, w.mono, w.fit, styles.middle)}>
                      {placeWords(problem)}
                    </td>
                    <td {...stylex.props(w.reportCell, styles.middle)}>{problem.words}</td>
                    <td {...stylex.props(w.reportCell, w.fit, styles.middle)}>
                      <button
                        type="button"
                        data-testid="formula-diagnostic-copy"
                        aria-label={m.release_copyValue()}
                        title={m.release_copyValue()}
                        onClick={(event) => {
                          event.stopPropagation()
                          copy(problem.words)
                        }}
                        {...stylex.props(styles.iconAction)}
                      >
                        <CopyIcon size={13} aria-hidden />
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </>
      )}
    </div>
  )
}

/** the count on the line above the findings: what is in the way, or else what is only noted */
const isErrorIn =
  (state: CompileState) =>
  ({ severity }: SourceProblem): boolean =>
    severity === (state === 'failed' ? 'error' : 'warning')
