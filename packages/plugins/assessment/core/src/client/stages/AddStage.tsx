import { useId, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import * as commonMessages from '@qualy/web-i18n/messages'
import { Feedback, Field } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { NativeSelect } from '@qualy/ui/native-select'
import { Stepper } from '@qualy/ui/stepper'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useTemplateChoices } from '../phase/template-choices.tsx'
import { withOne } from './arranging.ts'
import type { Stages } from './use-stages.ts'
import { useSeen } from './use-seen.ts'
import { DAY, momentOf, wallOf } from './wall.ts'
import { useStageTimes } from './words.ts'
import * as m from '#messages'

// One more stage: from a template or empty, at the end, or behind one of those
// that have a time, where whatever comes after it is put off by as long as it
// lasts.

const styles = stylex.create({
  form: { display: 'flex', flexDirection: 'column', gap: 16 },
  title: { margin: 0, fontSize: 14, lineHeight: '22px', fontWeight: 600 },
  legend: {
    display: 'block',
    marginBlockEnd: 6,
    fontSize: 14,
    lineHeight: '20px',
    fontWeight: 500,
  },
  chips: { display: 'flex', flexWrap: 'wrap', gap: { default: 6, [breakpoints.phone]: 8 } },
  chip: {
    height: { default: 30, [breakpoints.phone]: 44 },
    paddingInline: { default: 10, [breakpoints.phone]: 14 },
    borderRadius: 8,
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    cursor: 'pointer',
    outline: 'none',
    backgroundColor: { default: tokens.surface, ':hover': tokens.hoverSurface },
    boxShadow: {
      default: `inset 0 0 0 1px ${tokens.border}`,
      ':focus-visible': `0 0 0 2px ${tokens.focusRing}`,
    },
  },
  picked: { fontWeight: 600, boxShadow: `inset 0 0 0 1.5px ${tokens.foreground}` },
  times: {
    paddingBlock: 12,
    paddingInline: 14,
    borderRadius: 10,
    backgroundColor: tokens.surfaceInset,
    fontSize: 14,
    lineHeight: '22px',
    fontVariantNumeric: 'tabular-nums',
  },
  row: { display: 'flex', alignItems: 'center', gap: 12 },
  word: { flexShrink: 0, color: tokens.mutedForeground },
  end: { marginInlineStart: 'auto', textAlign: 'end' },
  put: {
    marginBlockStart: 4,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.warningForeground,
    textWrap: 'pretty',
  },
  keys: { display: 'flex', justifyContent: 'flex-end', gap: 8 },
  keyWide: { height: 48, flexGrow: 1 },
})

const LONGEST = 366

export function AddStage({
  work,
  wide = false,
  onAdded,
  onClose,
}: {
  work: Stages
  /** in the hand it is a sheet of its own, with one key across */
  wide?: boolean
  /** its place in the plan, for it to be opened there */
  onAdded: (index: number) => void
  onClose: () => void
}) {
  const { zone, arrange, said } = work
  const { stages, shape, from } = useSeen(work)
  const { moment, until } = useStageTimes()
  const place = useId()
  const templates = useTemplateChoices('phase')
  const [templateId, pick] = useState('')
  const [name, rename] = useState('')
  const [behind, stand] = useState('')
  const [days, last] = useState(2)
  const template = templates.items.find(({ id }) => id === templateId)?.phases[0]
  // behind the one in force and every one with a time, as long as another with
  // a time comes after it
  const places = stages.flatMap((stage, index) =>
    index >= Math.max(0, shape.now) &&
    stage.standing !== 'over' &&
    stage.standing !== 'undated' &&
    stages[index + 1]?.at != null
      ? [{ id: stage.id, index, name: stage.name }]
      : [],
  )
  const after = places.find(({ id }) => id === behind)
  const begins = after === undefined ? null : stages[after.index + 1]!.at!
  const ends = begins === null ? null : momentOf(wallOf(begins, zone) + days * DAY, zone)
  const pushed =
    after === undefined ? [] : stages.slice(after.index + 1).filter(({ at }) => at !== null)
  const called = name.trim()
  const add = () => {
    const spot = after === undefined ? null : { index: after.index, days }
    const next = withOne(stages, called, spot, zone)
    arrange.mutate(
      {
        next,
        from,
        added: {
          name: called,
          description: template?.description ?? '',
          opens: template?.permissionProfile ?? [],
        },
        done: m.stages_added({ name: called }),
      },
      {
        onSuccess: () => {
          onClose()
          onAdded(next.findIndex(({ id }) => id === null))
        },
      },
    )
  }
  const chip = (id: string, label: string, takes: string) => (
    <button
      key={id}
      type="button"
      role="radio"
      aria-checked={templateId === id}
      onClick={() => {
        // a name that came from the template before goes with it; one's own stays
        const given = templates.items.find((one) => one.id === templateId)?.name ?? ''
        if (called === given) rename(takes)
        pick(id)
      }}
      {...stylex.props(styles.chip, templateId === id && styles.picked)}
    >
      {label}
    </button>
  )
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (called !== '' && !arrange.isPending) add()
      }}
      {...stylex.props(styles.form)}
    >
      {!wide && <h3 {...stylex.props(styles.title)}>{m.stages_add()}</h3>}
      {templates.items.length > 0 && (
        <div>
          <div {...stylex.props(styles.legend)}>{m.stages_template()}</div>
          <div role="radiogroup" aria-label={m.stages_template()} {...stylex.props(styles.chips)}>
            {chip('', m.stages_blank(), '')}
            {templates.items.map((one) => chip(one.id, one.name, one.name))}
          </div>
          {templates.controls}
        </div>
      )}
      <Field label={m.stages_name()} required>
        {(id, control) => (
          <Input
            id={id}
            {...control}
            maxLength={100}
            autoComplete="off"
            value={name}
            onChange={(event) => rename(event.target.value)}
          />
        )}
      </Field>
      {places.length > 0 && (
        <div>
          <label htmlFor={place}>
            <span {...stylex.props(styles.legend)}>{m.stages_where()}</span>
          </label>
          <NativeSelect id={place} value={behind} onChange={(event) => stand(event.target.value)}>
            <option value="">{m.stages_atEnd()}</option>
            {places.map((one) => (
              <option key={one.id} value={one.id}>
                {m.stages_behind({ name: one.name })}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}
      {begins !== null && ends !== null && (
        <div {...stylex.props(styles.times)}>
          <div {...stylex.props(styles.row)}>
            <span {...stylex.props(styles.word)}>{m.stages_lasts()}</span>
            <span {...stylex.props(styles.end)}>
              <Stepper
                framed
                value={days}
                min={1}
                max={LONGEST}
                label={m.stages_lasts()}
                unit={m.deadline_unit()}
                lessLabel={m.deadline_less()}
                moreLabel={m.deadline_more()}
                onChange={last}
              />
            </span>
          </div>
          <div {...stylex.props(styles.row)}>
            <span {...stylex.props(styles.word)}>{m.stages_begins()}</span>
            <span {...stylex.props(styles.end)}>{moment(begins)}</span>
          </div>
          <div {...stylex.props(styles.row)}>
            <span {...stylex.props(styles.word)}>{m.stages_ends()}</span>
            <span {...stylex.props(styles.end)}>{until(ends)}</span>
          </div>
          <div {...stylex.props(styles.put)}>
            {pushed.length === 1
              ? m.stages_pushesOne({ name: pushed[0]!.name, days })
              : m.stages_pushes({ name: pushed[0]!.name, count: pushed.length, days })}
          </div>
        </div>
      )}
      <Feedback message={arrange.error === null ? null : said(arrange.error)} />
      <div {...stylex.props(styles.keys)}>
        {!wide && (
          <Button variant="outline" onClick={onClose}>
            {commonMessages.action_cancel()}
          </Button>
        )}
        <Button
          type="submit"
          disabled={called === '' || arrange.isPending}
          className={wide ? stylex.props(styles.keyWide).className : undefined}
        >
          {m.stages_addKey()}
        </Button>
      </div>
    </form>
  )
}
