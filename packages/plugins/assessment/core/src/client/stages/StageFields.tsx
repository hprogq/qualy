import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon } from 'lucide-react'
import { Field } from '@qualy/ui/admin'
import { Input } from '@qualy/ui/input'
import { Textarea } from '@qualy/ui/textarea'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { questionsIn } from '../contents/question-tree.ts'
import type { Ask } from './asks.ts'
import type { Stage } from './plan.ts'
import { opensFiling } from './scopes.ts'
import type { Stages } from './use-stages.ts'
import * as m from '#messages'

const styles = stylex.create({
  fields: { display: 'flex', flexDirection: 'column', gap: 18 },
  scope: { margin: 0, padding: 0, borderWidth: 0, fontSize: 14, lineHeight: '20px' },
  legend: { padding: 0, marginBlockEnd: 6, fontWeight: 500 },
  rows: {
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: 9,
    overflow: 'hidden',
    backgroundColor: tokens.surface,
  },
  row: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: { default: 40, [breakpoints.phone]: 50 },
    alignItems: 'center',
    gap: 8,
    paddingBlock: 6,
    paddingInline: 11,
    textAlign: 'start',
    outline: 'none',
    cursor: { default: 'pointer', ':disabled': 'default' },
    backgroundColor: { default: 'transparent', ':hover:not(:disabled)': tokens.hoverSurface },
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  second: {
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  words: { minWidth: 0, flexGrow: 1 },
  which: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  glyph: { width: 14, height: 14, flexShrink: 0, color: tokens.mutedForeground },
})

/** what a stage is called and said to be for, what it waits for, and what and whom it is open to */
export function StageFields({
  work,
  stage,
  onAsk,
}: {
  work: Stages
  stage: Stage
  onAsk: (ask: Ask) => void
}) {
  const { may, put, tree } = work
  // what is over keeps the words it ran under; only its name may still be put right
  const still = stage.standing === 'over' || !may
  const titles = new Map(
    [...tree.loose, ...tree.tops.flatMap(questionsIn)].map(({ id, title }) => [id, title] as const),
  )
  return (
    <div {...stylex.props(styles.fields)}>
      <Field
        label={m.stages_name()}
        {...(stage.name.trim() === '' ? { error: m.stages_nameless() } : {})}
      >
        {(id, control) => (
          <Input
            id={id}
            {...control}
            maxLength={100}
            disabled={!may}
            value={stage.name}
            onChange={(event) => put(stage.id, { name: event.target.value })}
          />
        )}
      </Field>
      <Field label={m.stages_description()} hint={m.stages_descriptionHint()}>
        {(id, control) => (
          <Textarea
            id={id}
            {...control}
            rows={3}
            maxLength={500}
            disabled={still}
            value={stage.description}
            onChange={(event) => put(stage.id, { description: event.target.value })}
          />
        )}
      </Field>
      {stage.standing === 'undated' && (
        <Field label={m.stages_note()} hint={m.stages_noteHint()}>
          {(id, control) => (
            <Input
              id={id}
              {...control}
              maxLength={200}
              disabled={!may}
              placeholder={m.stages_notePlaceholder()}
              value={stage.note}
              onChange={(event) => put(stage.id, { note: event.target.value })}
            />
          )}
        </Field>
      )}
      {opensFiling(stage) && (
        <fieldset {...stylex.props(styles.scope)}>
          <legend {...stylex.props(styles.legend)}>{m.stages_scope()}</legend>
          <div {...stylex.props(styles.rows)}>
            <button
              type="button"
              disabled={still}
              onClick={() => onAsk({ kind: 'items', id: stage.id })}
              {...stylex.props(styles.row)}
            >
              <span {...stylex.props(styles.words)}>
                {stage.items.length === 0
                  ? m.stages_allItems()
                  : m.stages_itemsCount({ count: stage.items.length })}
                {stage.items.length > 0 && (
                  <span {...stylex.props(styles.which)}>
                    {stage.items.flatMap((id) => titles.get(id) ?? []).join(m.settings_listJoin())}
                  </span>
                )}
              </span>
              {!still && <ChevronDownIcon aria-hidden {...stylex.props(styles.glyph)} />}
            </button>
            <button
              type="button"
              disabled={still}
              onClick={() => onAsk({ kind: 'people', id: stage.id })}
              {...stylex.props(styles.row, styles.second)}
            >
              <span {...stylex.props(styles.words)}>
                {stage.admits === null
                  ? m.stages_everybody()
                  : m.stages_peopleCount({ count: stage.admits })}
              </span>
              {!still && <ChevronDownIcon aria-hidden {...stylex.props(styles.glyph)} />}
            </button>
          </div>
        </fieldset>
      )}
    </div>
  )
}
