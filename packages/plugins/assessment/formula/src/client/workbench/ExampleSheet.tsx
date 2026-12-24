import * as stylex from '@stylexjs/stylex'
import type { ReactNode } from 'react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { Field } from '@qualy/ui/admin'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@qualy/ui/sheet'
import { useLocale } from '@qualy/web-i18n'
import type { NormalizedInputSchema } from '@qualy/value-schema'
import { CircleCheckIcon, CircleXIcon } from 'lucide-react'
import type { DraftExample } from '../draft/content.ts'
import { amountOf, type Tried } from '../language/use-outcomes.ts'
import { outcomeWords, reasonWords } from '../words/report-words.ts'
import { ExampleExpected, ExampleInput } from './ExampleFields.tsx'
import { ToneDot } from './workbench-parts.tsx'
import { workbenchStyles as w } from './workbench-styles.ts'
import * as m from '#messages'

const styles = stylex.create({
  caseSheet: { width: { default: 420, [breakpoints.phone]: null } },
  caseBody: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexDirection: 'column',
    gap: 12,
    overflowY: 'auto',
    paddingInline: 24,
    paddingBottom: 16,
  },
  // the three parts of an example, each under its own heading on its own ground
  casePart: { display: 'flex', flexDirection: 'column', gap: 6 },
  casePartTitle: {
    margin: 0,
    fontSize: 11,
    fontWeight: 600,
    letterSpacing: '0.06em',
    color: tokens.mutedForeground,
  },
  casePartBody: {
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
    padding: 12,
    borderRadius: tokens.radiusMd,
    backgroundColor: tokens.surfaceInset,
  },
  caseVerdict: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    margin: 0,
    paddingBlock: 10,
    paddingInline: 12,
    borderRadius: tokens.radiusMd,
    backgroundColor: tokens.surfaceInset,
    fontSize: 13,
  },
  caseVerdictGood: {
    backgroundColor: `color-mix(in oklab, ${tokens.success} 12%, ${tokens.surface})`,
    color: tokens.successForeground,
  },
  caseVerdictBad: {
    backgroundColor: `color-mix(in oklab, ${tokens.danger} 10%, ${tokens.surface})`,
    color: tokens.danger,
  },
  caseVerdictWords: { minWidth: 0, overflowWrap: 'anywhere' },
  caseFoot: { display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 6 },
})

/**
 * One example, beside the editor where its fields have room. What is changed
 * here is the draft's at once, and what the formula makes of it is said at the
 * foot as soon as it is known. Without `onChange` it is only read.
 */
export function ExampleSheet({
  open,
  narrow,
  example,
  parameters,
  tried,
  nameDefault,
  hint,
  onClose,
  onChange,
  onRemove,
  onLoadIntoTry,
}: {
  readonly open: boolean
  readonly narrow: boolean
  /** kept while the sheet slides away, so that its words stay put */
  readonly example: DraftExample | undefined
  readonly parameters: NormalizedInputSchema
  readonly tried: Tried | undefined
  readonly nameDefault: string
  readonly hint: string
  readonly onClose: () => void
  readonly onChange?: (change: Partial<Omit<DraftExample, 'key'>>) => void
  readonly onRemove?: () => void
  readonly onLoadIntoTry?: () => void
}) {
  const locale = useLocale()
  const verdict = tried?.verdict ?? 'not-run'
  const outcome = tried?.outcome ?? null
  const amount = amountOf(outcome)
  const disabled = onChange === undefined
  const problems = outcome?.outcome === 'invalid' ? outcome.problems : []
  const expectation = problems.find(({ at }) => at === 'expected')
  const words =
    outcome === null
      ? (verdict === 'working' ? m.editor_running : m.examples_notRun)()
      : verdict === 'fix'
        ? m.examples_needsFixHint()
        : (outcomeWords(outcome, parameters, locale) ??
          (verdict === 'passed'
            ? m.editor_resultPassed()
            : verdict === 'failed'
              ? m.editor_resultFailed({ actual: amount ?? '' })
              : m.editor_resultActual({ value: amount ?? '' })))

  /** one part of an example, under its own heading, so the three do not run together */
  const part = (title: string, body: ReactNode) => (
    <section {...stylex.props(styles.casePart)}>
      <h3 {...stylex.props(styles.casePartTitle)}>{title}</h3>
      <div {...stylex.props(styles.casePartBody)}>{body}</div>
    </section>
  )

  return (
    <Sheet
      open={open && example !== undefined}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <SheetContent side={narrow ? 'bottom' : 'right'} restfulFocus xstyle={styles.caseSheet}>
        <SheetHeader>
          <SheetTitle>{(disabled ? m.editor_releaseCaseTitle : m.examples_editTitle)()}</SheetTitle>
          <SheetDescription>{hint}</SheetDescription>
        </SheetHeader>
        {example === undefined ? null : (
          <>
            <div
              // the fields hold what is typed; another example has its own
              key={example.key}
              data-testid="formula-case-editor"
              {...stylex.props(styles.caseBody)}
            >
              {part(
                m.editor_testName(),
                <Field label={m.editor_testName()} hideLabel>
                  {(id) => (
                    <Input
                      id={id}
                      value={example.name}
                      maxLength={100}
                      disabled={disabled}
                      placeholder={nameDefault}
                      onChange={(event) => onChange?.({ name: event.target.value })}
                    />
                  )}
                </Field>,
              )}
              {part(
                m.editor_testInput(),
                <ExampleInput
                  parameters={parameters}
                  input={example.input}
                  onInput={(input) => onChange?.({ input })}
                  problems={problems}
                  scope={`case-${example.key}`}
                  disabled={disabled}
                />,
              )}
              {part(
                m.editor_expectedLabel(),
                <ExampleExpected
                  expected={example.expected}
                  onExpected={(expected) => onChange?.({ expected })}
                  problem={expectation === undefined ? undefined : reasonWords(expectation)}
                  hideLabel
                  disabled={disabled}
                />,
              )}
              {/* what the formula makes of it, in the same place every time */}
              <p
                data-testid="formula-case-verdict"
                data-verdict={verdict}
                aria-live="polite"
                {...stylex.props(
                  styles.caseVerdict,
                  verdict === 'passed' && styles.caseVerdictGood,
                  verdict === 'failed' && styles.caseVerdictBad,
                )}
              >
                {verdict === 'passed' ? (
                  <CircleCheckIcon size={15} aria-hidden />
                ) : verdict === 'failed' ? (
                  <CircleXIcon size={15} aria-hidden />
                ) : (
                  <ToneDot tone={verdict === 'fix' ? 'warn' : 'quiet'} />
                )}
                <span {...stylex.props(styles.caseVerdictWords)}>{words}</span>
              </p>
            </div>
            <SheetFooter xstyle={styles.caseFoot}>
              {onLoadIntoTry === undefined ? null : (
                <Button variant="ghost" size="sm" onClick={onLoadIntoTry}>
                  {m.editor_loadIntoTry()}
                </Button>
              )}
              <span {...stylex.props(w.spring)} />
              {onRemove === undefined ? null : (
                <Button variant="ghost" size="sm" onClick={onRemove}>
                  {m.editor_removeTest()}
                </Button>
              )}
              <Button size="sm" onClick={onClose}>
                {m.examples_done()}
              </Button>
            </SheetFooter>
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}
