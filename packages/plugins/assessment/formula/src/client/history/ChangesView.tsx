import * as stylex from '@stylexjs/stylex'
import { useMemo, type ReactNode } from 'react'
import { Nothing } from '@qualy/ui/nothing'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLocale } from '@qualy/web-i18n'
import { EqualIcon } from 'lucide-react'
import { canonicalJson } from '../../canonical.ts'
import { formulaChanges, pairedExamples } from '../../changes.ts'
import { CodeDiff } from '../code/CodeDiff.tsx'
import type { SavedContent } from '../draft/content.ts'
import { parameterChanges, type ParameterChange } from '../review/parameter-diff.ts'
import { amountWords } from '../words/amount-words.ts'
import { workbenchStyles as w } from '../workbench/workbench-styles.ts'
import * as m from '#messages'

// What one state of a formula changes in another, part by part: its
// parameters, its code, its examples. A part that is the same is not there.

const styles = stylex.create({
  part: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    margin: 0,
    paddingBlock: '14px 6px',
    paddingInline: { default: 28, [breakpoints.phone]: 16 },
    fontSize: 12.5,
    lineHeight: '18px',
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
  row: {
    position: 'relative',
    display: 'flex',
    flexWrap: 'wrap',
    boxSizing: 'border-box',
    minHeight: 36,
    alignItems: 'baseline',
    columnGap: 14,
    rowGap: 2,
    paddingBlock: 7,
    paddingInline: { default: 28, [breakpoints.phone]: 16 },
    lineHeight: '22px',
    '::before': {
      content: '""',
      position: 'absolute',
      insetBlock: 0,
      insetInlineStart: 0,
      width: 3,
      backgroundColor: 'var(--bar)',
    },
  },
  added: {
    '--bar': marks.settled,
    backgroundColor: `color-mix(in oklab, ${marks.settled} 9%, transparent)`,
  },
  removed: {
    '--bar': marks.past,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 3.5%, transparent)`,
    color: tokens.mutedForeground,
  },
  changed: { '--bar': tokens.foreground },
  name: { margin: 0, fontWeight: 500 },
  struck: { textDecorationLine: 'line-through', textDecorationColor: marks.past },
  key: { fontSize: 13, color: tokens.surfaceMutedForeground },
  said: { color: tokens.surfaceMutedForeground },
  was: {
    marginInlineEnd: 6,
    color: tokens.mutedForeground,
    textDecorationLine: 'line-through',
    textDecorationColor: marks.past,
  },
  now: { color: tokens.foreground },
  // in the middle of whatever it is shown in
  alike: { display: 'flex', minHeight: '100%', flexDirection: 'column' },
  moved: {
    margin: 0,
    paddingBlock: 14,
    paddingInline: { default: 28, [breakpoints.phone]: 16 },
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
})

function Row({
  kind,
  name,
  code,
  children,
}: {
  readonly kind: 'added' | 'removed' | 'changed'
  readonly name: string
  readonly code?: string
  readonly children?: ReactNode
}) {
  return (
    <div data-kind={kind} {...stylex.props(styles.row, styles[kind])}>
      <span {...stylex.props(styles.name, kind === 'removed' && styles.struck)}>{name}</span>
      {code !== undefined && <span {...stylex.props(w.code, styles.key)}>{code}</span>}
      {children}
    </div>
  )
}

/** what became of the parameters, a line to each that is not what it was */
export function ParameterChangeRows({ changes }: { readonly changes: readonly ParameterChange[] }) {
  return changes.map(({ key, title, kind, lines }) => (
    <Row key={key} kind={kind} name={title} code={key}>
      {kind === 'changed' ? (
        lines.map(({ label, before, after }, index) => (
          <span key={index} {...stylex.props(styles.said)}>
            {label} {before !== null && <s {...stylex.props(styles.was)}>{before}</s>}
            {after !== null && <span {...stylex.props(styles.now)}>{after}</span>}
          </span>
        ))
      ) : (
        <span {...stylex.props(styles.said)}>{lines[0]?.after ?? lines[0]?.before}</span>
      )}
    </Row>
  ))
}

export function ChangesView({
  before,
  after,
  language,
}: {
  readonly before: SavedContent
  readonly after: SavedContent
  readonly language: string
}) {
  const locale = useLocale()
  const parameters = useMemo(
    () => parameterChanges(before.parameters, after.parameters, locale),
    [before.parameters, after.parameters, locale],
  )
  const examples = useMemo(
    () =>
      pairedExamples(before.examples, after.examples).filter(
        (pair) => canonicalJson(pair.before) !== canonicalJson(pair.after),
      ),
    [before.examples, after.examples],
  )
  const changes = useMemo(() => formulaChanges(before, after), [before, after])
  const part = (words: string) => <h3 {...stylex.props(styles.part)}>{words}</h3>
  const told = parameters.parameters.length > 0 || parameters.reordered
  if (!told && changes.code === 0 && examples.length === 0) {
    return (
      <div {...stylex.props(styles.alike)}>
        <Nothing
          fills
          icon={EqualIcon}
          title={m.change_nothing()}
          says={m.change_nothingSays()}
          data-testid="formula-changes-none"
        />
      </div>
    )
  }
  return (
    <div data-testid="formula-changes">
      {told && (
        <section>
          {part(m.parameters_label())}
          <ParameterChangeRows changes={parameters.parameters} />
          {parameters.reordered && (
            <p {...stylex.props(styles.moved)}>{m.review_parametersReordered()}</p>
          )}
        </section>
      )}
      {changes.code > 0 && (
        <section>
          {part(m.change_partCode())}
          <CodeDiff
            before={before.source}
            after={after.source}
            language={language}
            label={m.change_partCode()}
          />
        </section>
      )}
      {examples.length > 0 && (
        <section>
          {part(m.editor_tests())}
          {examples.map(({ before: was, after: now }, index) => (
            <Row
              key={index}
              kind={was === null ? 'added' : now === null ? 'removed' : 'changed'}
              name={(now ?? was)!.name}
            >
              {was !== null &&
                now !== null &&
                canonicalJson(was.input) !== canonicalJson(now.input) && (
                  <span {...stylex.props(styles.said)}>{m.change_inputs()}</span>
                )}
              {(was === null || now === null || was.expected !== now.expected) && (
                <span {...stylex.props(styles.said)}>
                  {m.examples_expectedColumn()}{' '}
                  {was !== null && now !== null && (
                    <s {...stylex.props(styles.was)}>{amountWords(was.expected)}</s>
                  )}
                  <span {...stylex.props(now !== null && styles.now)}>
                    {amountWords((now ?? was)!.expected)}
                  </span>
                </span>
              )}
            </Row>
          ))}
        </section>
      )}
    </div>
  )
}
