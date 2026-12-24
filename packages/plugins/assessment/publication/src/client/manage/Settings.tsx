import { useId, useState, type ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { useLocale } from '@qualy/web-i18n'
import { useBatchZone, useWhen, ZoneNote } from '@qualy/plugin-assessment/client/round'
import { useApi, useApiMutation, useApiQuery, useLeaveGuard } from '@qualy/web-runtime'
import { Field, RadioGroup } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { DateTimePicker } from '@qualy/ui/date-time-picker'
import { Input } from '@qualy/ui/input'
import { Tick, TickGrid } from '@qualy/ui/screen'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { Switch } from '@qualy/ui/switch'
import { Textarea } from '@qualy/ui/textarea'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import * as commonMessages from '@qualy/web-i18n/messages'
import * as m from '#messages'
import { itemsInOrder, mainGroups } from '../../paper.ts'
import {
  publicationApi,
  type PublicationAudience,
  type PublicationDetail,
  type PublicationStage,
  type PublicationTiming,
} from '../api.ts'
import { sayFailure } from '../refusals.ts'

// Everything about a publication that is decided and may be decided again:
// what it is called and said beside it, when it is open, and what people see
// of each other. What it holds is not here, and never changes by a setting.

const phone = '@media (max-width: 767.98px)'

const styles = stylex.create({
  form: { display: 'flex', flexDirection: 'column' },
  section: {
    display: 'grid',
    gridTemplateColumns: { default: '15rem minmax(0, 1fr)', [phone]: 'minmax(0, 1fr)' },
    columnGap: 40,
    rowGap: 16,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.border,
    paddingBlock: { default: 24, ':first-child': '0 24px' },
  },
  words: { display: 'flex', flexDirection: 'column', gap: 4 },
  title: { margin: 0, fontSize: 14, fontWeight: 600 },
  hint: { margin: 0, fontSize: 13, lineHeight: 1.6, color: tokens.mutedForeground },
  fields: { display: 'flex', minWidth: 0, maxWidth: '40rem', flexDirection: 'column', gap: 18 },
  pair: {
    display: 'grid',
    gap: 16,
    gridTemplateColumns: { default: 'repeat(2, minmax(0, 1fr))', [phone]: 'minmax(0, 1fr)' },
  },
  // the switch is pressed past its track, which is what lines up with the rest
  switchRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    marginInlineStart: -7,
    fontSize: 14,
  },
  fixed: { fontSize: 14, fontVariantNumeric: 'tabular-nums' },
  foot: {
    position: 'sticky',
    bottom: 0,
    zIndex: 5,
    display: 'flex',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 8,
    backgroundColor: tokens.background,
    paddingBlock: 14,
  },
  unsaved: { marginInlineEnd: 'auto', fontSize: 13, color: tokens.warningForeground },
})

interface Draft {
  readonly name: string
  readonly notes: string
  readonly timing: PublicationTiming
  readonly audience: PublicationAudience
}

const draftOf = ({ name, notes, timing, audience }: PublicationDetail): Draft => ({
  name,
  notes,
  timing,
  audience,
})

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

export function Settings({
  publication,
  stages,
}: {
  publication: PublicationDetail
  stages: readonly PublicationStage[]
}) {
  const api = useApi(publicationApi)
  const query = useApiQuery(publicationApi)
  const queryClient = useQueryClient()
  const saved = draftOf(publication)
  // only what was touched here: the rest is as it is saved, by whomever
  const [touched, setTouched] = useState<Partial<Draft>>({})
  const { name, notes, timing, audience } = { ...saved, ...touched }
  const { revision } = publication
  const put = (change: Partial<Draft>) => setTouched((now) => ({ ...now, ...change }))
  const show = (change: Partial<PublicationAudience>) =>
    put({ audience: { ...audience, ...change } })

  const change = {
    ...(name.trim() === saved.name ? {} : { name: name.trim() }),
    ...(notes === saved.notes ? {} : { notes }),
    ...(same(timing, saved.timing) ? {} : { timing }),
    ...(same(audience, saved.audience) ? {} : { audience }),
  }
  const changed = Object.keys(change).length > 0
  const complete = name.trim() !== '' && (timing.kind === 'times' || timing.stageId !== '')

  const save = useApiMutation({
    mutationFn: () =>
      api.assessmentPublication.changePublication({
        params: { publicationId: publication.id },
        payload: { revision, ...change },
      }),
    onSuccess: () => {
      toast.success(m.set_saved())
      setTouched({})
    },
    onError: (error) => toast.error(sayFailure(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: query.assessmentPublication.key() }),
  })
  useLeaveGuard({
    when: changed,
    ...(complete
      ? {
          onSave: async () => {
            try {
              await save.mutateAsync()
              return true
            } catch {
              // the reason is on the page, where the reader is left to read it
              return false
            }
          },
        }
      : {}),
  })

  const { round, state } = publication
  const ended = state === 'ended'
  return (
    <div data-testid="publication-settings" {...stylex.props(styles.form)}>
      <Section title={m.set_basics()}>
        <Field label={m.set_name()} required>
          {(id, control) => (
            <Input
              id={id}
              {...control}
              value={name}
              maxLength={100}
              onChange={(event) => put({ name: event.target.value })}
            />
          )}
        </Field>
        <Field label={m.set_notes()} hint={m.set_notesHint()}>
          {(id, control) => (
            <Textarea
              id={id}
              {...control}
              value={notes}
              rows={4}
              maxLength={5000}
              onChange={(event) => put({ notes: event.target.value })}
            />
          )}
        </Field>
      </Section>

      {!ended && (
        <Section title={m.fact_window()}>
          <Opening
            timing={timing}
            stages={stages}
            open={state === 'open'}
            openedAt={publication.opensAt}
            onChange={(next) => put({ timing: next })}
          />
        </Section>
      )}

      <Section title={m.fact_others()} hint={m.set_othersHint()}>
        <Others audience={audience} publication={publication} onChange={show} />
      </Section>

      <Section title={m.fact_ranks()} hint={m.set_ranksHint()}>
        <label {...stylex.props(styles.switchRow)}>
          <Switch
            checked={audience.ranks}
            onCheckedChange={(next: boolean) => show({ ranks: next })}
          />
          {m.set_ranks()}
        </label>
        {audience.ranks && (
          <>
            <Kinds
              label={m.set_rankWithin()}
              everybody={m.set_rankAll()}
              of={(unit) => m.set_rankUnit({ unit })}
              value={audience.rankWithin}
              kinds={round.unitTypes}
              onChange={(rankWithin) => show({ rankWithin })}
            />
            {mainGroups(round.groups).length > 0 && (
              <Ties
                ties={audience.ties}
                groups={mainGroups(round.groups)}
                onChange={(ties) => show({ ties })}
              />
            )}
          </>
        )}
      </Section>

      <div {...stylex.props(styles.foot)}>
        {changed && <span {...stylex.props(styles.unsaved)}>{m.set_unsaved()}</span>}
        <Button
          variant="outline"
          disabled={!changed || save.isPending}
          onClick={() => setTouched({})}
        >
          {m.set_discard()}
        </Button>
        <Button
          data-testid="publication-save"
          disabled={!changed || !complete || save.isPending}
          onClick={() => save.mutate()}
        >
          {m.set_save()}
        </Button>
      </div>
    </div>
  )
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section aria-label={title} {...stylex.props(styles.section)}>
      <div {...stylex.props(styles.words)}>
        <h2 {...stylex.props(styles.title)}>{title}</h2>
        {hint !== undefined && <p {...stylex.props(styles.hint)}>{hint}</p>}
      </div>
      <div {...stylex.props(styles.fields)}>{children}</div>
    </section>
  )
}

/** when it is open: for as long as a stage is, or at times of its own */
function Opening({
  timing,
  stages,
  open,
  openedAt,
  onChange,
}: {
  timing: PublicationTiming
  stages: readonly PublicationStage[]
  /** it is on show: when that began is a fact, and only its end can be decided */
  open: boolean
  openedAt: string | null
  onChange: (timing: PublicationTiming) => void
}) {
  const id = useId()
  const { moment, span } = useWhen()
  const locale = useLocale()
  const zone = useBatchZone()
  const at = (value: string | null, next: (value: string | null) => void, placeholder: string) => (
    <DateTimePicker
      value={value}
      onChange={next}
      placeholder={placeholder}
      {...(zone === undefined ? {} : { timeZone: zone })}
      clearLabel={commonMessages.action_clear()}
      closeLabel={commonMessages.action_close()}
      hourLabel={commonMessages.clock_hour()}
      minuteLabel={commonMessages.clock_minute()}
      secondLabel={commonMessages.clock_second()}
      monthLabel={commonMessages.calendar_month()}
      yearLabel={commonMessages.calendar_year()}
      localeTag={locale}
    />
  )
  const followed = timing.kind === 'stage' ? stages.find((one) => one.id === timing.stageId) : null
  const times =
    timing.kind === 'times'
      ? timing
      : { kind: 'times' as const, opensAt: open ? openedAt : null, closesAt: null }
  return (
    <>
      <RadioGroup
        variant="cards"
        paired
        legend={m.set_timing()}
        name={`${id}-timing`}
        selected={timing.kind}
        onChange={(kind) =>
          onChange(kind === 'times' ? times : { kind: 'stage', stageId: stages.at(0)?.id ?? '' })
        }
        options={[
          {
            value: 'stage',
            label: m.set_timingStage(),
            hint: m.set_timingStageHint(),
            // it cannot begin to follow one after it has opened by itself
            disabled: stages.length === 0 || (open && timing.kind !== 'stage'),
          },
          { value: 'times', label: m.set_timingOwn(), hint: m.set_timingOwnHint() },
        ]}
      />
      {timing.kind === 'stage' && (
        <Field
          label={m.set_stage()}
          hint={
            followed === undefined || followed === null
              ? undefined
              : (span(
                  followed.startsAt === null ? null : Date.parse(followed.startsAt),
                  followed.endsAt === null ? null : Date.parse(followed.endsAt),
                ) ??
                (followed.startsAt === null
                  ? m.window_stageUntimed({ stage: followed.name })
                  : m.window_from({ from: moment(Date.parse(followed.startsAt)) })))
          }
        >
          {(field) => (
            <Select
              value={timing.stageId}
              disabled={open}
              onValueChange={(stageId) => onChange({ kind: 'stage', stageId })}
            >
              <SelectTrigger id={field} data-testid="publication-stage">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {stages.map((stage) => (
                  <SelectItem key={stage.id} value={stage.id}>
                    {stage.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </Field>
      )}
      {timing.kind === 'times' && (
        <>
          <div {...stylex.props(styles.pair)}>
            <Field label={m.set_opens()}>
              {() =>
                open ? (
                  <span {...stylex.props(styles.fixed)}>
                    {openedAt === null ? '' : moment(Date.parse(openedAt))}
                  </span>
                ) : (
                  at(
                    timing.opensAt,
                    (opensAt) => onChange({ ...timing, opensAt }),
                    m.set_opensNow(),
                  )
                )
              }
            </Field>
            <Field label={m.set_closes()}>
              {() =>
                at(
                  timing.closesAt,
                  (closesAt) => onChange({ ...timing, closesAt }),
                  m.set_closesNever(),
                )
              }
            </Field>
          </div>
          <ZoneNote at={timing.opensAt ?? timing.closesAt} />
        </>
      )}
    </>
  )
}

/** how far others are opened, and to whom */
function Others({
  audience,
  publication,
  onChange,
}: {
  audience: PublicationAudience
  publication: PublicationDetail
  onChange: (change: Partial<PublicationAudience>) => void
}) {
  const id = useId()
  const { round } = publication
  const items = itemsInOrder(round.groups, round.items)
  const shown = new Set(audience.items)
  return (
    <>
      <RadioGroup
        variant="cards"
        paired
        legend={m.set_others()}
        name={`${id}-others`}
        selected={audience.others}
        onChange={(others) => onChange({ others: others as PublicationAudience['others'] })}
        options={(['none', 'total', 'groups', 'items'] as const)
          // a round that is one group has no parts to show
          .filter((value) => value !== 'groups' || mainGroups(round.groups).length > 0)
          .map((value) => ({
            value,
            label: m.others_shown({ shown: value }),
            ...(value === 'none' ? { hint: m.set_othersNoneHint() } : {}),
          }))}
      />
      {audience.others === 'items' && (
        <Field label={m.set_items()}>
          {() => (
            <TickGrid columns={2} flush label={m.set_items()}>
              {items.map((item) => (
                <Tick
                  key={item.id}
                  checked={shown.has(item.id)}
                  onChange={(on) =>
                    onChange({
                      items: items
                        .map(({ id: one }) => one)
                        .filter((one) => (one === item.id ? on : shown.has(one))),
                    })
                  }
                  label={item.title}
                  {...(item.channels.includes('participant') || item.channels.length === 0
                    ? {}
                    : { tally: m.set_itemRecorded() })}
                />
              ))}
            </TickGrid>
          )}
        </Field>
      )}
      {audience.others !== 'none' && (
        <Kinds
          label={m.set_within()}
          everybody={m.set_withinAll()}
          of={(unit) => m.set_withinUnit({ unit })}
          value={audience.within}
          kinds={round.unitTypes}
          onChange={(within) => onChange({ within })}
        />
      )}
    </>
  )
}

const EVERYBODY = 'everybody'

/** everybody, or the people of one unit of a kind */
function Kinds({
  label,
  everybody,
  of,
  value,
  kinds,
  onChange,
}: {
  label: string
  everybody: string
  of: (unit: string) => string
  value: string | null
  kinds: readonly { readonly id: string; readonly name: string }[]
  onChange: (kind: string | null) => void
}) {
  return (
    <Field label={label}>
      {(id) => (
        <Select
          value={value ?? EVERYBODY}
          onValueChange={(next) => onChange(next === EVERYBODY ? null : next)}
        >
          <SelectTrigger id={id}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={EVERYBODY}>{everybody}</SelectItem>
            {kinds.map((kind) => (
              <SelectItem key={kind.id} value={kind.id}>
                {of(kind.name)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </Field>
  )
}

/** the parts compared where totals are equal, in the order they were ticked */
function Ties({
  ties,
  groups,
  onChange,
}: {
  ties: readonly string[]
  groups: readonly { readonly id: string; readonly name: string }[]
  onChange: (ties: readonly string[]) => void
}) {
  return (
    <Field label={m.set_ties()} hint={m.set_tiesHint()}>
      {() => (
        <TickGrid columns={2} flush label={m.set_ties()}>
          {groups.map((group) => {
            const at = ties.indexOf(group.id)
            return (
              <Tick
                key={group.id}
                checked={at >= 0}
                onChange={(on) =>
                  onChange(on ? [...ties, group.id] : ties.filter((one) => one !== group.id))
                }
                label={group.name}
                {...(at < 0 ? {} : { tally: String(at + 1) })}
              />
            )
          })}
        </TickGrid>
      )}
    </Field>
  )
}
