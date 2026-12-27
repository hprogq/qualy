import * as stylex from '@stylexjs/stylex'
import { useMemo, type ReactNode } from 'react'
import { Skeleton } from '@qualy/ui/skeleton'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { displayTitle, inputOrder, kindOf, type NormalizedInputSchema } from '@qualy/value-schema'
import { useList, useLocale } from '@qualy/web-i18n'
import { CopyIcon } from 'lucide-react'
import { CodeLines, Line } from '../code/CodeLines.tsx'
import { linesOf } from '../code/lines.ts'
import { useSourceInk } from '../code/use-source-ink.ts'
import { isBlank } from '../draft/content.ts'
import type { FormulaLanguageClient } from '../language/index.ts'
import { constraintRules } from '../words/constraint-words.ts'
import { kindWords } from '../words/kind-words.ts'
import { IconKey } from '../workbench/IconKey.tsx'
import { workbenchStyles as w } from '../workbench/workbench-styles.ts'
import { copyCode } from './copy-code.ts'
import { lineStyles } from './line-styles.ts'
import * as m from '#messages'

// One formula to be read, one's own or somebody else's: its code, and beside
// it whatever else there is to know, a tab to each. Where there is no room for
// both the second goes under the first.

const TWO = '@container folio (min-width: 1040px)'

const styles = stylex.create({
  two: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexDirection: { default: 'column', [TWO]: 'row' },
    fontSize: 14,
    lineHeight: '22px',
  },
  says: {
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    flexDirection: 'column',
  },
  gets: {
    display: 'flex',
    boxSizing: 'border-box',
    width: { default: '100%', [TWO]: 468 },
    maxWidth: { default: null, [TWO]: '46%' },
    height: { default: '44%', [TWO]: 'auto' },
    minHeight: 0,
    flexShrink: 0,
    flexDirection: 'column',
    borderInlineStartWidth: { default: 0, [TWO]: 1 },
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.divider,
    borderTopWidth: { default: 1, [TWO]: 0 },
    borderTopStyle: 'solid',
    borderTopColor: tokens.border,
  },
  codeHead: {
    display: 'flex',
    boxSizing: 'border-box',
    height: 46,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingInline: '28px 14px',
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  codeTitle: { margin: 0, fontSize: 14, lineHeight: '22px', fontWeight: 600 },
  code: { minHeight: 0, flexGrow: 1, overflow: 'auto', overscrollBehavior: 'contain' },
  waiting: { display: 'flex', flexDirection: 'column', gap: 14, padding: '20px 28px' },
})

export const Waiting = () => (
  <div role="status" {...stylex.props(styles.waiting)}>
    {['42%', '66%', '54%', '70%', '38%'].map((width, index) => (
      <Skeleton key={index} height={11} width={width} radius={4} />
    ))}
  </div>
)

export function Halves({
  code,
  children,
}: {
  readonly code: ReactNode
  readonly children: ReactNode
}) {
  return (
    <div {...stylex.props(styles.two)}>
      <section aria-label={m.editor_source()} {...stylex.props(styles.says)}>
        {code}
      </section>
      <section {...stylex.props(styles.gets)}>{children}</section>
    </div>
  )
}

/** the source in lines, to be read and copied; undefined until it was read */
export function CodeHalf({
  source,
  client,
  testId,
}: {
  readonly source: string | undefined
  readonly client: FormulaLanguageClient | null
  readonly testId: string
}) {
  return (
    <>
      <div {...stylex.props(styles.codeHead)}>
        <h3 {...stylex.props(styles.codeTitle)}>{m.editor_source()}</h3>
        <IconKey
          label={m.list_copyCode()}
          disabled={isBlank(source ?? '')}
          onClick={() => copyCode(source ?? '')}
        >
          <CopyIcon size={16} aria-hidden />
        </IconKey>
      </div>
      <div data-testid={testId} {...stylex.props(styles.code)}>
        <Source source={source} client={client} />
      </div>
    </>
  )
}

export function Source({
  source,
  client,
}: {
  readonly source: string | undefined
  readonly client: FormulaLanguageClient | null
}) {
  const ink = useSourceInk(source ?? '', client)
  const lines = useMemo(() => linesOf(source ?? ''), [source])
  if (source === undefined) return <Waiting />
  if (isBlank(source)) return <p {...stylex.props(lineStyles.none)}>{m.trial_blank()}</p>
  return (
    <CodeLines aria-label={m.editor_source()}>
      {lines.map((text, index) => (
        <Line key={index} number={index + 1} text={text} ink={ink?.[index]} />
      ))}
    </CodeLines>
  )
}

/** what a formula has to be told, a line to each */
export function ParameterList({ parameters }: { readonly parameters: NormalizedInputSchema }) {
  const locale = useLocale()
  const list = useList()
  const names = inputOrder(parameters)
  if (names.length === 0) return <p {...stylex.props(lineStyles.none)}>{m.parameters_empty()}</p>
  return (
    <ul data-testid="formula-parameters" {...stylex.props(lineStyles.list)}>
      {names.map((name) => {
        const schema = parameters.properties[name]!
        const kind = kindOf(schema)
        const rules = constraintRules(schema, locale, true)
        const words =
          kind === 'choice'
            ? list(rules)
            : kind === 'boolean'
              ? kindWords(kind)
              : [kindWords(kind), ...rules.slice(0, 1)].join(m.words_and())
        const title = displayTitle(schema, name, locale)
        return (
          <li key={name} {...stylex.props(lineStyles.line, lineStyles.three)}>
            <span title={title} {...stylex.props(lineStyles.cut, lineStyles.title)}>
              {title}
            </span>
            <span title={name} {...stylex.props(w.code, lineStyles.cut, lineStyles.key)}>
              {name}
            </span>
            <span title={words} {...stylex.props(lineStyles.cut, lineStyles.quiet)}>
              {words}
            </span>
          </li>
        )
      })}
    </ul>
  )
}
