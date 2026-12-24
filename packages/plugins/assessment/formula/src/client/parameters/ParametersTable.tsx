import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { Button } from '@qualy/ui/button'
import { EmptyRow } from '@qualy/ui/empty-row'
import { useLocale } from '@qualy/web-i18n'
import {
  displayDescription,
  displayTitle,
  inputOrder,
  kindOf,
  type NormalizedInputSchema,
} from '@qualy/value-schema'
import { PencilIcon, Trash2Icon } from 'lucide-react'
import { constraintRules } from '../words/constraint-words.ts'
import { kindWords } from '../words/kind-words.ts'
import { workbenchStyles as w } from '../workbench/workbench-styles.ts'
import { ReorderHandle } from './ReorderHandle.tsx'
import { useReorder } from './use-reorder.ts'
import * as m from '#messages'

// What a formula is told, one parameter a line: the words people see, the name
// the source uses, and what may be filled in. The draft's can be changed from
// here; a version's, a revision's and a template's are only read.

const styles = stylex.create({
  columns: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'minmax(7rem, 1.1fr) minmax(6rem, 1fr) 4rem minmax(0, 2.4fr)',
      [breakpoints.phone]: 'minmax(0, 1fr) auto',
    },
    columnGap: 14,
    alignItems: 'center',
    paddingInline: 16,
  },
  editable: {
    gridTemplateColumns: {
      default: '20px minmax(7rem, 1.1fr) minmax(6rem, 1fr) 4rem minmax(0, 2.4fr) 60px',
      [breakpoints.phone]: '20px minmax(0, 1fr) auto 60px',
    },
    paddingLeft: 10,
  },
  head: {
    height: 30,
    flexShrink: 0,
    fontSize: 11,
    fontWeight: 500,
    color: tokens.mutedForeground,
    backgroundColor: tokens.surfaceInset,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  row: {
    minHeight: 40,
    paddingBlock: 7,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    fontSize: 13,
    lineHeight: '19px',
  },
  open: {
    cursor: 'pointer',
    backgroundColor: { default: null, ':hover': tokens.surfaceInset },
  },
  lifted: { opacity: 0.6 },
  before: { boxShadow: `inset 0 2px 0 0 ${tokens.primary}` },
  after: { boxShadow: `inset 0 -2px 0 0 ${tokens.primary}` },
  title: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 1 },
  words: { fontWeight: 500, overflowWrap: 'anywhere' },
  hint: { fontSize: 11.5, lineHeight: '17px', color: tokens.mutedForeground },
  name: {
    minWidth: 0,
    fontSize: 12,
    overflowWrap: 'anywhere',
    color: tokens.surfaceMutedForeground,
    display: { default: null, [breakpoints.phone]: 'none' },
  },
  // under the title, where a phone has no column for it
  nameBelow: {
    fontSize: 11.5,
    color: tokens.mutedForeground,
    display: { default: 'none', [breakpoints.phone]: 'block' },
  },
  kind: { whiteSpace: 'nowrap', color: tokens.surfaceMutedForeground },
  rules: {
    display: 'flex',
    minWidth: 0,
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 14,
    rowGap: 2,
    fontSize: 12.5,
    color: tokens.surfaceMutedForeground,
    overflowWrap: 'anywhere',
    gridColumn: { default: null, [breakpoints.phone]: '1 / -1' },
  },
  rulesEditable: {
    order: { default: null, [breakpoints.phone]: 1 },
    gridColumn: { default: null, [breakpoints.phone]: '2 / -1' },
  },
  noPhone: { display: { default: null, [breakpoints.phone]: 'none' } },
  acts: { display: 'inline-flex', gap: 4, justifySelf: 'end' },
})

export function ParametersTable({
  parameters,
  editing,
}: {
  readonly parameters: NormalizedInputSchema
  /** what a draft's rows can do; without it they are only read */
  readonly editing?: {
    readonly onOpen: (name: string) => void
    readonly onRemove: (name: string) => void
    readonly onMove: (from: number, to: number) => void
  }
}) {
  const locale = useLocale()
  const names = inputOrder(parameters)
  const order = useReorder(names.length, (from, to) => editing?.onMove(from, to))
  if (names.length === 0) {
    return (
      <div {...stylex.props(w.emptyFill)}>
        <EmptyRow>{editing === undefined ? m.parameters_none() : m.parameters_empty()}</EmptyRow>
      </div>
    )
  }
  return (
    <div data-testid="formula-parameters">
      <div {...stylex.props(styles.columns, editing && styles.editable, styles.head)}>
        {editing === undefined ? null : <span />}
        <span>{m.parameter_title()}</span>
        <span {...stylex.props(styles.noPhone)}>{m.parameter_name()}</span>
        <span>{m.parameters_kind()}</span>
        <span {...stylex.props(styles.noPhone)}>{m.parameters_rule()}</span>
        {editing === undefined ? null : <span />}
      </div>
      {names.map((name, index) => {
        const schema = parameters.properties[name]!
        const title = displayTitle(schema, name, locale)
        const hint = displayDescription(schema, locale)
        return (
          <div
            key={name}
            data-testid="formula-parameter"
            data-name={name}
            {...(editing === undefined
              ? {}
              : { ...order.row(index), onClick: () => editing.onOpen(name) })}
            {...stylex.props(
              styles.columns,
              editing && styles.editable,
              styles.row,
              editing && styles.open,
              order.lifted(index) && styles.lifted,
              order.edge(index) === 'before' && styles.before,
              order.edge(index) === 'after' && styles.after,
            )}
          >
            {editing === undefined ? null : (
              <ReorderHandle
                name={title}
                onClick={(event) => event.stopPropagation()}
                {...order.handle(index)}
              />
            )}
            <span {...stylex.props(styles.title)}>
              <span {...stylex.props(styles.words)}>{title}</span>
              <span {...stylex.props(w.code, styles.nameBelow)}>{name}</span>
              {hint === undefined ? null : <span {...stylex.props(styles.hint)}>{hint}</span>}
            </span>
            <span {...stylex.props(w.code, styles.name)}>{name}</span>
            <span {...stylex.props(styles.kind)}>{kindWords(kindOf(schema))}</span>
            <span {...stylex.props(styles.rules, editing && styles.rulesEditable)}>
              {constraintRules(schema, locale).map((piece, at) => (
                <span key={at}>{piece}</span>
              ))}
            </span>
            {editing === undefined ? null : (
              <span {...stylex.props(styles.acts)}>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  data-testid="formula-parameter-edit"
                  aria-label={m.parameter_editNamed({ name: title })}
                  title={m.parameter_edit()}
                  onClick={(event) => {
                    event.stopPropagation()
                    editing.onOpen(name)
                  }}
                >
                  <PencilIcon />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  data-testid="formula-parameter-remove"
                  aria-label={m.parameter_removeNamed({ name: title })}
                  title={m.parameter_remove()}
                  onClick={(event) => {
                    event.stopPropagation()
                    editing.onRemove(name)
                  }}
                >
                  <Trash2Icon />
                </Button>
              </span>
            )}
          </div>
        )
      })}
    </div>
  )
}
