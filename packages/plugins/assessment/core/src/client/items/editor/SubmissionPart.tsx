import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon, PlusIcon } from 'lucide-react'
import { useLocale } from '@qualy/web-i18n'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

import { PartCount } from './PartCount.tsx'
import {
  CardFoot,
  DragHandle,
  EmptyRow,
  FootAction,
  FormCard,
  FormPart,
  ProblemLine,
  TakesCell,
} from './Rows.tsx'
import { SummaryChoice } from './SummaryChoice.tsx'
import { form } from './form.stylex.ts'
import { admittedSchemaOf, parameterSchemaOf, parameterTitle } from './draft/schema.ts'
import { type FieldDraft, linkOf } from './draft/shape.ts'
import { type Question } from './use-question.ts'
import { TYPE_LABEL, fieldTakesOf, kindWords, problemWords, takesOf } from './words.ts'
import * as m from '#messages'

// What a participant fills in, one line to a field, in the order it is
// asked. Pressing a line opens the field; its handle moves it. Where the
// score is worked out by a formula, a line also says which of the values it
// takes the field feeds, so the form can be read against the table above it
// without opening either.

const styles = stylex.create({
  grid: {
    display: 'grid',
    minWidth: 0,
    flexGrow: 1,
    gridTemplateColumns: {
      default: 'minmax(0, 1.2fr) minmax(0, 1.4fr) 52px 14px',
      [form.narrow]: 'minmax(0, 1fr) 52px 14px',
    },
    columnGap: 12,
    rowGap: 3,
    alignItems: 'center',
  },
  // one column more, for the value of the formula each field feeds
  gridFeeds: {
    gridTemplateColumns: {
      default: 'minmax(0, 1.2fr) minmax(0, 1.3fr) 52px minmax(0, 0.9fr) 14px',
      [form.narrow]: 'minmax(0, 1fr) 52px 14px',
    },
  },
  head: {
    height: 30,
    paddingLeft: 38,
    paddingRight: 14,
    fontSize: 12,
    color: tokens.mutedForeground,
    backgroundColor: tokens.surfaceInset,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  wide: { display: { default: 'block', [form.narrow]: 'none' } },
  row: {
    position: 'relative',
    display: 'flex',
    minWidth: 0,
    alignItems: 'stretch',
    borderBottomWidth: { default: 1, ':last-child': 0 },
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    backgroundColor: {
      default: 'transparent',
      ':hover': `color-mix(in oklab, ${tokens.surfaceMuted} 55%, transparent)`,
    },
  },
  lifted: { backgroundColor: `color-mix(in oklab, ${tokens.surfaceMuted} 80%, transparent)` },
  markBefore: { boxShadow: `inset 0 2px 0 0 ${tokens.primary}` },
  markAfter: { boxShadow: `inset 0 -2px 0 0 ${tokens.primary}` },
  handle: { display: 'flex', width: 26, flexShrink: 0, justifyContent: 'center' },
  open: {
    minHeight: 44,
    paddingLeft: 12,
    paddingRight: 14,
    paddingBlock: 6,
    fontFamily: 'inherit',
    fontSize: 13,
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: 'transparent',
    borderWidth: 0,
    cursor: 'pointer',
  },
  name: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: 500,
  },
  unnamed: { color: tokens.mutedForeground },
  takes: {
    minWidth: 0,
    overflow: 'hidden',
    gridColumn: { default: null, [form.narrow]: '1 / 2' },
    gridRow: { default: null, [form.narrow]: '2' },
  },
  required: { gridRow: { default: null, [form.narrow]: '1 / span 2' } },
  optional: { color: tokens.mutedForeground },
  feeds: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  problem: { gridColumn: '1 / -1' },
  chevron: {
    width: 14,
    height: 14,
    color: tokens.mutedForeground,
    gridRow: { default: null, [form.narrow]: '1 / span 2' },
  },
  icon: { width: 14, height: 14 },
  lines: { paddingInline: 14, paddingBlock: 8 },
})

/** what a drag carries, so that nothing else dropped here is taken for a field */
const CARRIED = 'qualy/form-field'

export function SubmissionPart({
  question,
  attempted,
}: {
  question: Question
  attempted: boolean
}) {
  const locale = useLocale()
  const { draft, contract, problems } = question
  const [held, setHeld] = useState<string | null>(null)
  const [drop, setDrop] = useState<{ key: string; edge: 'before' | 'after' } | null>(null)
  const feeds = draft.scoring.method === 'calculated' && contract !== null
  const loose = problems.filter(
    (one) => one.block === 'form' && one.entity === undefined && one.tone === 'error',
  )
  const edgeOf = (event: React.DragEvent) => {
    const box = event.currentTarget.getBoundingClientRect()
    return event.clientY < box.top + box.height / 2 ? ('before' as const) : ('after' as const)
  }
  const move = (dragged: string, target: string, edge: 'before' | 'after') => {
    if (dragged === target) return
    question.setDraft((previous) => {
      const from = previous.fields.find((one) => one.key === dragged)
      if (from === undefined) return previous
      const fields = previous.fields.filter((one) => one !== from)
      const at = fields.findIndex((one) => one.key === target)
      if (at < 0) return previous
      fields.splice(edge === 'before' ? at : at + 1, 0, from)
      return { ...previous, fields }
    })
  }
  return (
    <FormPart
      title={m.items_form()}
      area="form"
      testId="item-form"
      count={<PartCount problems={problems} area="form" attempted={attempted} />}
    >
      <FormCard testId="scoring-form" block="form">
        {draft.fields.length === 0 ? (
          <EmptyRow testId="form-empty">{m.items_formNone()}</EmptyRow>
        ) : (
          <div aria-hidden {...stylex.props(styles.grid, feeds && styles.gridFeeds, styles.head)}>
            <span>{m.items_columnField()}</span>
            <span {...stylex.props(styles.wide)}>{m.items_columnTypeRange()}</span>
            <span>{m.items_columnRequirement()}</span>
            {feeds && <span {...stylex.props(styles.wide)}>{m.items_columnFeeds()}</span>}
            <span />
          </div>
        )}
        {draft.fields.map((field) => (
          <FieldRow
            key={field.key}
            question={question}
            field={field}
            feeds={feeds}
            locale={locale}
            lifted={held === field.key}
            mark={drop?.key === field.key ? drop.edge : null}
            onHold={() => setHeld(field.key)}
            onRelease={() => setHeld(null)}
            drag={{
              draggable: held === field.key,
              onDragStart: (event) => {
                event.dataTransfer.setData(CARRIED, field.key)
                event.dataTransfer.effectAllowed = 'move'
              },
              onDragEnd: () => {
                setHeld(null)
                setDrop(null)
              },
              onDragOver: (event) => {
                if (!event.dataTransfer.types.includes(CARRIED)) return
                event.preventDefault()
                setDrop({ key: field.key, edge: edgeOf(event) })
              },
              onDragLeave: () => setDrop((mark) => (mark?.key === field.key ? null : mark)),
              onDrop: (event) => {
                event.preventDefault()
                setDrop(null)
                const dragged = event.dataTransfer.getData(CARRIED)
                if (dragged !== '') move(dragged, field.key, edgeOf(event))
              },
            }}
          />
        ))}
        {loose.length > 0 && (
          <div {...stylex.props(styles.lines)}>
            {loose.map((one) => (
              <ProblemLine
                key={`${one.code}:${one.reason ?? ''}`}
                testId="block-problem"
                block="form"
                code={one.code}
              >
                {problemWords(one)}
              </ProblemLine>
            ))}
          </div>
        )}
        <CardFoot>
          <FootAction
            icon={<PlusIcon aria-hidden {...stylex.props(styles.icon)} />}
            label={m.items_formAdd()}
            testId="form-add"
            onClick={() => question.setSheet({ kind: 'new-field' })}
          />
        </CardFoot>
        <SummaryChoice question={question} />
      </FormCard>
    </FormPart>
  )
}

function FieldRow({
  question,
  field,
  feeds,
  locale,
  lifted,
  mark,
  onHold,
  onRelease,
  drag,
}: {
  question: Question
  field: FieldDraft
  /** the form feeds a formula, and a row says which of its values */
  feeds: boolean
  locale: string
  lifted: boolean
  mark: 'before' | 'after' | null
  onHold: () => void
  onRelease: () => void
  drag: React.HTMLAttributes<HTMLElement>
}) {
  const { draft, contract, problems } = question
  const separator = m.items_listSeparator()
  const link = linkOf(draft, contract, field.id)
  const parameter = link === undefined ? undefined : parameterSchemaOf(contract, link.parameter)
  const admitted =
    link === undefined || parameter === undefined
      ? null
      : admittedSchemaOf(link.recognition, parameter)
  const unnamed = field.label.trim() === ''
  const required = field.required || (link !== undefined && draft.mode === 'direct')
  const problem = problems.find(
    (one) => one.entity?.kind === 'field' && one.entity.key === field.key,
  )
  return (
    <div
      {...stylex.props(
        styles.row,
        lifted && styles.lifted,
        mark === 'before' && styles.markBefore,
        mark === 'after' && styles.markAfter,
      )}
      data-testid="form-field-row"
      data-field-key={field.key}
      data-linked={link !== undefined}
      data-required={field.required}
      data-problem={problem?.code}
      {...drag}
    >
      <span {...stylex.props(styles.handle)}>
        <DragHandle onPress={onHold} onRelease={onRelease} />
      </span>
      <button
        type="button"
        {...stylex.props(styles.grid, feeds && styles.gridFeeds, styles.open)}
        onClick={() => question.setSheet({ kind: 'field', key: field.key })}
      >
        {/* the field's own name, linked or not: what it feeds is said at
            the end of the line */}
        <span {...stylex.props(styles.name, unnamed && styles.unnamed)}>
          {unnamed ? m.items_fieldUnnamed() : field.label}
        </span>
        <span {...stylex.props(styles.takes)}>
          {admitted === null ? (
            <TakesCell
              kind={TYPE_LABEL[field.type]()}
              separator={separator}
              {...fieldTakesOf(field)}
            />
          ) : (
            <TakesCell
              kind={kindWords(admitted)}
              separator={separator}
              {...takesOf(admitted, locale)}
            />
          )}
        </span>
        <span {...stylex.props(styles.required, !required && styles.optional)}>
          {(required ? m.items_fieldRequired : m.items_optional)()}
        </span>
        {feeds && (
          <span
            {...stylex.props(styles.wide, styles.feeds)}
            data-testid={link === undefined ? undefined : 'field-link-tag'}
          >
            {link === undefined ? '' : parameterTitle(contract, link.parameter, locale)}
          </span>
        )}
        <ChevronRightIcon aria-hidden {...stylex.props(styles.chevron)} />
        {problem !== undefined && (
          <span {...stylex.props(styles.problem)}>
            <ProblemLine testId="row-problem" code={problem.code}>
              {problemWords(problem)}
            </ProblemLine>
          </span>
        )}
      </button>
    </div>
  )
}
