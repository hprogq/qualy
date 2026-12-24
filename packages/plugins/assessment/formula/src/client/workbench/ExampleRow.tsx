import * as stylex from '@stylexjs/stylex'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Button } from '@qualy/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { MoreVerticalIcon, Trash2Icon, TriangleAlertIcon } from 'lucide-react'
import { amountOf, type Tried, type Verdict } from '../language/use-outcomes.ts'
import type { InputFact } from '../words/report-words.ts'
import { exampleStyles } from './example-grid.ts'
import * as m from '#messages'

// One example on one line: what goes in, what should come out, and what does.
//
// Nothing here is typed into; a press opens the example in a sheet. On a
// phone the same facts stand on a card.

/** how many facts a line shows before it counts the rest */
const FACTS_SHOWN = 2
/** how long the mark that takes a line away stays armed */
const ARMED_MS = 3_000

const styles = stylex.create({
  case: {
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    cursor: 'pointer',
    backgroundColor: { default: null, ':hover': tokens.surfaceInset },
  },
  caseOpen: { backgroundColor: tokens.selectedSurface },
  name: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'center',
    height: 19,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
  },
  unnamed: { color: tokens.mutedForeground },
  facts: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 1, paddingBlock: 1 },
  fact: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'baseline',
    gap: 8,
    fontSize: 11.5,
    lineHeight: '17px',
  },
  factLabel: {
    flexShrink: 0,
    color: tokens.mutedForeground,
  },
  factValue: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
  },
  rest: {
    fontSize: 11,
    lineHeight: '16px',
    color: tokens.mutedForeground,
  },
  number: {
    height: 19,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    textAlign: 'right',
    fontSize: 12.5,
    fontVariantNumeric: 'tabular-nums',
  },
  expected: { color: tokens.mutedForeground },
  absent: { color: tokens.mutedForeground },
  wrong: { color: tokens.danger },
  verdictCell: { display: 'flex', height: 19, alignItems: 'center' },
  verdict: {
    display: 'inline-flex',
    minWidth: 0,
    alignItems: 'center',
    gap: 5,
    fontSize: 12,
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  verdictPassed: { color: tokens.successForeground },
  verdictFailed: { color: tokens.danger },
  verdictFix: { color: tokens.warningForeground },
  dot: {
    width: 6,
    height: 6,
    flexShrink: 0,
    borderRadius: '9999px',
    backgroundColor: `color-mix(in oklab, ${tokens.mutedForeground} 40%, transparent)`,
  },
  dotPassed: { backgroundColor: tokens.success },
  dotFailed: { backgroundColor: tokens.danger },
  dotFix: { backgroundColor: tokens.warning },
  // the answer is on its way: a ring where a filled dot will be
  dotWorking: {
    backgroundColor: 'transparent',
    boxShadow: `inset 0 0 0 1.5px color-mix(in oklab, ${tokens.mutedForeground} 55%, transparent)`,
  },
  menu: { display: 'inline-flex', alignItems: 'center', gap: 4, justifySelf: 'end' },
  removeArmed: {
    borderColor: tokens.danger,
    backgroundColor: {
      default: `color-mix(in oklab, ${tokens.danger} 12%, ${tokens.surface})`,
      ':hover': `color-mix(in oklab, ${tokens.danger} 20%, ${tokens.surface})`,
    },
    color: { default: tokens.danger, ':disabled': tokens.mutedForeground },
  },
  remove: {
    display: 'inline-flex',
    width: 22,
    height: 22,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: 6,
    padding: 0,
    backgroundColor: { default: tokens.surface, ':hover': tokens.surfaceMuted },
    color: { default: tokens.surfaceMutedForeground, ':disabled': tokens.mutedForeground },
    cursor: { default: 'pointer', ':disabled': 'default' },
  },

  card: { display: 'flex', flexDirection: 'column', gap: 6, paddingBlock: 12, paddingInline: 16 },
  cardLine: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 8 },
  cardName: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 14,
    fontWeight: 500,
  },
  cardFacts: {
    display: 'flex',
    minWidth: 0,
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 12,
    rowGap: 3,
    fontSize: 11.5,
    lineHeight: '17px',
  },
  cardFact: { display: 'inline-flex', alignItems: 'baseline', gap: 5 },
  cardNumbers: {
    display: 'flex',
    alignItems: 'baseline',
    gap: 14,
    fontSize: 12,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
  spring: { flexGrow: 1 },
})

const WORDS = {
  passed: m.editor_resultPassed,
  failed: m.report_failed,
  unexpected: m.examples_noExpectation,
  fix: m.examples_needsFix,
  working: m.editor_running,
  'not-run': m.examples_notRun,
} as const

const LOOKS: Readonly<
  Record<Verdict, readonly [words: stylex.StyleXStyles, dot: stylex.StyleXStyles] | null>
> = {
  passed: [styles.verdictPassed, styles.dotPassed],
  failed: [styles.verdictFailed, styles.dotFailed],
  unexpected: null,
  fix: [styles.verdictFix, styles.dotFix],
  working: [null, styles.dotWorking],
  'not-run': null,
}

export function ExampleRow({
  index,
  name,
  facts,
  expected,
  tried,
  detail = null,
  open,
  onOpen,
  narrow = false,
  onLoadIntoTry,
  onDuplicate,
  onRemove,
}: {
  readonly index: number
  readonly name: string
  /** the example's input, parameter by parameter, in the order they are shown in */
  readonly facts: readonly InputFact[]
  readonly expected: string
  readonly tried: Tried
  /** what there is to say of the outcome beyond its verdict */
  readonly detail?: string | null
  /** its sheet is the one showing */
  readonly open: boolean
  readonly onOpen: () => void
  readonly narrow?: boolean
  readonly onLoadIntoTry?: () => void
  /** left out where the examples are a record, or the formula is archived */
  readonly onDuplicate?: () => void
  readonly onRemove?: () => void
}) {
  const { verdict } = tried
  const amount = amountOf(tried.outcome)
  const shown = facts.slice(0, FACTS_SHOWN)
  const rest = facts.length - shown.length

  const verdictWords = (
    <span
      data-testid="formula-case-result"
      data-verdict={verdict}
      data-fresh={tried.fresh ? true : undefined}
      title={detail ?? undefined}
      {...stylex.props(styles.verdict, LOOKS[verdict]?.[0])}
    >
      <span aria-hidden {...stylex.props(styles.dot, LOOKS[verdict]?.[1])} />
      {WORDS[verdict]()}
    </span>
  )

  const actions = (
    <span onClick={(event) => event.stopPropagation()} {...stylex.props(styles.menu)}>
      {onRemove === undefined ? null : <RemoveMark onRemove={onRemove} />}
      {onLoadIntoTry === undefined && onDuplicate === undefined ? null : (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={m.examples_menu()}
              data-testid="formula-test-menu"
            >
              <MoreVerticalIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {onLoadIntoTry === undefined ? null : (
              <DropdownMenuItem onSelect={onLoadIntoTry}>{m.editor_loadIntoTry()}</DropdownMenuItem>
            )}
            {onDuplicate === undefined ? null : (
              <DropdownMenuItem onSelect={onDuplicate}>{m.editor_copyTest()}</DropdownMenuItem>
            )}
            {onRemove === undefined ? null : (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={onRemove}>
                  {m.editor_removeTest()}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </span>
  )

  const marks = {
    'data-testid': 'formula-test-case',
    'data-verdict': verdict,
    'data-index': index,
    role: 'button' as const,
    tabIndex: 0,
    'aria-haspopup': 'dialog' as const,
    onClick: onOpen,
    onKeyDown: (event: KeyboardEvent) => {
      // a key pressed on something inside the line is that thing's
      if (event.target !== event.currentTarget) return
      if (event.key !== 'Enter' && event.key !== ' ') return
      event.preventDefault()
      onOpen()
    },
  }
  const named = <span {...stylex.props(narrow ? styles.cardName : styles.name)}>{name}</span>
  const factsOf = (look: stylex.StyleXStyles) =>
    shown.map((fact) => (
      <span key={fact.label} {...stylex.props(look)}>
        <span {...stylex.props(styles.factLabel)}>{fact.label}</span>
        <span {...stylex.props(styles.factValue)}>{fact.value}</span>
      </span>
    ))
  const more =
    rest > 0 ? (
      <span {...stylex.props(styles.rest)}>{m.examples_inputMore({ count: rest })}</span>
    ) : null

  if (narrow)
    return (
      <div {...marks} {...stylex.props(styles.case, styles.card, open && styles.caseOpen)}>
        <div {...stylex.props(styles.cardLine)}>
          {named}
          <span {...stylex.props(styles.spring)} />
          {verdictWords}
          {actions}
        </div>
        <span {...stylex.props(styles.cardFacts)}>
          {factsOf(styles.cardFact)}
          {more}
        </span>
        <span {...stylex.props(styles.cardNumbers)}>
          <span>
            {expected === ''
              ? m.examples_expectedNone()
              : m.examples_expectedIs({ value: expected })}
          </span>
          {amount === undefined ? null : (
            <span {...stylex.props(verdict === 'failed' && styles.wrong)}>
              {m.examples_actualIs({ value: amount })}
            </span>
          )}
        </span>
      </div>
    )

  return (
    <div
      {...marks}
      {...stylex.props(
        exampleStyles.columns,
        exampleStyles.row,
        styles.case,
        open && styles.caseOpen,
      )}
    >
      {named}
      <span {...stylex.props(styles.facts)}>
        {factsOf(styles.fact)}
        {more}
      </span>
      <span {...stylex.props(styles.number, styles.expected, expected === '' && styles.absent)}>
        {expected === '' ? m.examples_expectedNone() : expected}
      </span>
      <span {...stylex.props(styles.number, verdict === 'failed' && styles.wrong)}>{amount}</span>
      <span {...stylex.props(styles.verdictCell)}>{verdictWords}</span>
      {actions}
    </div>
  )
}

/**
 * Takes a line away in two presses: the first arms the mark, the second takes
 * the line. A press elsewhere, or a moment's pause, disarms it, so a dense
 * table cannot lose an example to one stray click.
 */
function RemoveMark({ onRemove }: { readonly onRemove: () => void }) {
  const [arming, setArming] = useState(false)
  const armed = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(armed.current), [])
  const words = (arming ? m.editor_removeConfirm : m.editor_removeTest)()
  return (
    <button
      type="button"
      data-testid="formula-test-remove"
      data-arming={arming ? true : undefined}
      aria-label={words}
      title={words}
      onClick={() => {
        clearTimeout(armed.current)
        setArming(!arming)
        if (arming) onRemove()
        else armed.current = setTimeout(() => setArming(false), ARMED_MS)
      }}
      onBlur={() => setArming(false)}
      {...stylex.props(styles.remove, arming && styles.removeArmed)}
    >
      {arming ? <TriangleAlertIcon size={13} aria-hidden /> : <Trash2Icon size={13} aria-hidden />}
    </button>
  )
}
