import * as stylex from '@stylexjs/stylex'
import { useState } from 'react'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import {
  PROFILE_LIMITS,
  displayTitle,
  inputOrder,
  kindOf,
  type NormalizedInputSchema,
} from '@qualy/value-schema'
import { useList, useLocale } from '@qualy/web-i18n'
import { ChevronRightIcon, PlusIcon } from 'lucide-react'
import type { ParameterEdit } from '../parameters/ParameterCard.tsx'
import type { ParameterMark } from '../parameters/ParameterLines.tsx'
import { ParameterSheet } from '../parameters/ParameterSheet.tsx'
import { constraintRules } from '../words/constraint-words.ts'
import { kindWords } from '../words/kind-words.ts'
import { workbenchStyles as w } from '../workbench/workbench-styles.ts'
import * as m from '#messages'

const styles = stylex.create({
  list: { minHeight: 0, flexGrow: 1, margin: 0, padding: 0, overflowY: 'auto', listStyle: 'none' },
  line: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: 64,
    alignItems: 'center',
    gap: 14,
    paddingBlock: 10,
    paddingInline: 16,
    borderWidth: '0 0 1px',
    borderStyle: 'solid',
    borderColor: tokens.divider,
    backgroundColor: { default: 'transparent', ':active:not(:disabled)': tokens.surfaceInset },
    font: 'inherit',
    textAlign: 'start',
    color: 'inherit',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  words: { minWidth: 0, flexGrow: 1 },
  head: { display: 'flex', minWidth: 0, alignItems: 'baseline', gap: 8 },
  title: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: 500,
  },
  key: {
    flexShrink: 0,
    maxWidth: '45%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  rules: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 14,
    lineHeight: '21px',
    color: tokens.mutedForeground,
  },
  unused: { flexShrink: 0, fontSize: 13, fontWeight: 500, color: tokens.warningForeground },
  piece: { alignSelf: 'center', width: 8, height: 8, flexShrink: 0, borderRadius: 2 },
  added: { backgroundColor: marks.settled },
  changed: { backgroundColor: tokens.foreground },
  onward: { flexShrink: 0, color: tokens.mutedForeground },
  add: { minHeight: 52, gap: 12, borderBottomWidth: 0, color: tokens.mutedForeground },
})

export function PhoneParameters({
  parameters,
  unused,
  marked,
  editing,
}: {
  readonly parameters: NormalizedInputSchema
  readonly unused?: ReadonlySet<string> | undefined
  readonly marked?: ReadonlyMap<string, ParameterMark> | undefined
  /** left out where they are only read */
  readonly editing?:
    | {
        readonly onDone: (edit: ParameterEdit) => void
        readonly onRemove: (name: string) => void
      }
    | undefined
}) {
  const locale = useLocale()
  const list = useList()
  const names = inputOrder(parameters)
  const [sheet, setSheet] = useState<{ readonly open: boolean; readonly name: string | null }>({
    open: false,
    name: null,
  })
  const close = () => setSheet((now) => ({ ...now, open: false }))
  return (
    <>
      <ul data-testid="formula-parameters" {...stylex.props(styles.list)}>
        {names.map((name) => {
          const schema = parameters.properties[name]!
          const mark = marked?.get(name)
          const rules = constraintRules(schema, locale, true)
          return (
            <li key={name}>
              <button
                type="button"
                data-testid="formula-parameter"
                data-name={name}
                disabled={editing === undefined}
                onClick={() => setSheet({ open: true, name })}
                {...stylex.props(styles.line)}
              >
                <span {...stylex.props(styles.words)}>
                  <span {...stylex.props(styles.head)}>
                    <span {...stylex.props(styles.title)}>
                      {displayTitle(schema, name, locale)}
                    </span>
                    {mark !== undefined && (
                      <span
                        aria-label={
                          mark === 'added' ? m.review_parameterAdded() : m.review_parameterChanged()
                        }
                        data-mark={mark}
                        {...stylex.props(styles.piece, styles[mark])}
                      />
                    )}
                    <span {...stylex.props(w.code, styles.key)}>{name}</span>
                    {unused?.has(name) === true && (
                      <span {...stylex.props(styles.unused)}>{m.parameter_unused()}</span>
                    )}
                  </span>
                  <span {...stylex.props(styles.rules)}>
                    {[
                      kindWords(kindOf(schema)),
                      ...(kindOf(schema) === 'choice' ? [list(rules)] : rules),
                    ].join(m.words_and())}
                  </span>
                </span>
                {editing !== undefined && (
                  <ChevronRightIcon size={16} aria-hidden {...stylex.props(styles.onward)} />
                )}
              </button>
            </li>
          )
        })}
        {editing !== undefined && names.length < PROFILE_LIMITS.inputParameters && (
          <li>
            <button
              type="button"
              data-testid="formula-parameter-add"
              onClick={() => setSheet({ open: true, name: null })}
              {...stylex.props(styles.line, styles.add)}
            >
              <PlusIcon size={20} strokeWidth={1.7} aria-hidden />
              {m.parameter_add()}
            </button>
          </li>
        )}
      </ul>
      {editing !== undefined && (
        <ParameterSheet
          open={sheet.open}
          parameters={parameters}
          name={sheet.name}
          onClose={close}
          onDone={(edit) => {
            close()
            editing.onDone(edit)
          }}
          onRemove={(name) => {
            close()
            editing.onRemove(name)
          }}
        />
      )}
    </>
  )
}
