import { useId, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import type { Effect } from 'effect'
import { useLocale } from '@qualy/web-i18n'
import { useBatchZone, useWhen, ZoneNote } from '@qualy/plugin-assessment/client/round'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import type { ApiError } from '@qualy/web-runtime/api'
import { Field, FormDialog, RadioGroup } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { DateTimePicker } from '@qualy/ui/date-time-picker'
import { Input } from '@qualy/ui/input'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import * as commonMessages from '@qualy/web-i18n/messages'
import * as m from '#messages'
import { publicationApi, type PublicationDetail, type PublicationStage } from '../api.ts'
import { sayFailure } from '../refusals.ts'

// Making a publication: what it is called, and the moment it shows the round
// as of. The same window makes one again for a draft, over what it held.

const styles = stylex.create({
  form: { display: 'flex', flexDirection: 'column', gap: 20 },
  moment: { display: 'flex', flexDirection: 'column', gap: 12 },
  quick: { display: 'flex', flexWrap: 'wrap', gap: 6 },
  quickKey: {
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: { default: tokens.border, ':hover': tokens.selectedBorder },
    borderRadius: 9999,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    paddingInline: 10,
    paddingBlock: 4,
    fontSize: 12.5,
    color: tokens.surfaceMutedForeground,
    cursor: 'pointer',
  },
  quickOn: { borderColor: tokens.selectedBorder, color: tokens.foreground },
  failed: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    borderRadius: tokens.radiusMd,
    backgroundColor: tokens.dangerSurface,
    paddingInline: 14,
    paddingBlock: 12,
    fontSize: 13,
    lineHeight: 1.6,
  },
  failedTitle: { margin: 0, fontWeight: 600, color: tokens.danger },
  failedList: {
    maxHeight: 180,
    overflowY: 'auto',
    margin: 0,
    padding: 0,
    listStyleType: 'none',
  },
  failedRow: { display: 'flex', flexWrap: 'wrap', columnGap: 10 },
  failedWho: { fontWeight: 500 },
  failedWhat: { color: tokens.surfaceMutedForeground },
})

interface Made {
  readonly publication: PublicationDetail
}
type MakeFailure = ApiError<
  typeof publicationApi,
  'assessmentPublication',
  'makePublication' | 'remakePublication'
>

interface Unscored {
  readonly total: number
  readonly people: readonly {
    readonly displayName: string
    readonly businessNo: string | null
    readonly items: readonly string[]
  }[]
}

export function MakeDialog({
  open,
  batchId,
  again,
  count,
  from,
  stages,
  onClose,
  onMade,
}: {
  open: boolean
  batchId: string
  /** the draft that is made again, when it is not a new one */
  again?: PublicationDetail
  /** how many the round has already, which names the next one */
  count: number
  /** the earliest moment it can show */
  from: string | null
  stages: readonly PublicationStage[]
  onClose: () => void
  onMade: (publication: PublicationDetail) => void
}) {
  const id = useId()
  const api = useApi(publicationApi)
  const query = useApiQuery(publicationApi)
  const queryClient = useQueryClient()
  const locale = useLocale()
  const zone = useBatchZone()
  const { moment } = useWhen()
  const [name, setName] = useState(() => m.make_nameDefault({ count: count + 1 }))
  const [when, setWhen] = useState<'now' | 'then'>('now')
  const [at, setAt] = useState<string | null>(null)
  const [unscored, setUnscored] = useState<Unscored | null>(null)

  const make = useApiMutation({
    mutationFn: (): Effect.Effect<Made, MakeFailure> => {
      const asOf = when === 'now' ? null : at
      return again === undefined
        ? api.assessmentPublication.makePublication({
            params: { batchId },
            payload: { name: name.trim(), asOf },
          })
        : api.assessmentPublication.remakePublication({
            params: { publicationId: again.id },
            payload: { asOf, contentHash: again.contentHash },
          })
    },
    onMutate: () => setUnscored(null),
    onSuccess: ({ publication }) => {
      toast.success(m.make_done())
      void queryClient.invalidateQueries({ queryKey: query.assessmentPublication.key() })
      onMade(publication)
    },
    onError: (error) => {
      if (error._tag === 'ASSESSMENT_PUBLICATION_UNSCORED') setUnscored(error)
      else toast.error(sayFailure(error))
    },
  })

  // the moments people reach for: where a stage began or ended, exactly
  const now = Date.now()
  const quick = [
    ...new Map(
      stages
        .flatMap(({ name: stage, startsAt, endsAt }) => [
          { at: startsAt, label: m.make_stageBegan({ stage }) },
          { at: endsAt, label: m.make_stageEnded({ stage }) },
        ])
        .flatMap(({ at: one, label }) =>
          one === null ||
          Date.parse(one) > now ||
          (from !== null && Date.parse(one) < Date.parse(from))
            ? []
            : [[one, label] as const],
        )
        .reverse(),
    ),
  ].slice(0, 6)
  const ready = (again !== undefined || name.trim() !== '') && (when === 'now' || at !== null)

  return (
    <FormDialog
      open={open}
      title={again === undefined ? m.make_title() : m.make_againTitle()}
      description={m.make_hint()}
      onClose={make.isPending ? () => {} : onClose}
      footer={
        <>
          <Button variant="outline" disabled={make.isPending} onClick={onClose}>
            {commonMessages.action_cancel()}
          </Button>
          <Button
            data-testid="publication-make"
            disabled={!ready || make.isPending}
            onClick={() => make.mutate()}
          >
            {make.isPending
              ? m.make_working()
              : again === undefined
                ? m.make_action()
                : m.act_remake()}
          </Button>
        </>
      }
    >
      <div {...stylex.props(styles.form)}>
        {again === undefined && (
          <Field label={m.set_name()} required>
            {(field, control) => (
              <Input
                id={field}
                {...control}
                value={name}
                maxLength={100}
                onChange={(event) => setName(event.target.value)}
              />
            )}
          </Field>
        )}
        <RadioGroup
          variant="cards"
          paired
          legend={m.fact_asOf()}
          name={`${id}-when`}
          selected={when}
          onChange={(next) => setWhen(next as 'now' | 'then')}
          options={[
            { value: 'now', label: m.make_now(), hint: m.make_nowHint() },
            {
              value: 'then',
              label: m.make_then(),
              ...(from === null
                ? {}
                : { hint: m.make_thenHint({ from: moment(Date.parse(from)) }) }),
            },
          ]}
        />
        {when === 'then' && (
          <div {...stylex.props(styles.moment)}>
            <DateTimePicker
              value={at}
              onChange={setAt}
              {...(zone === undefined ? {} : { timeZone: zone })}
              placeholder={m.make_pick()}
              clearLabel={commonMessages.action_clear()}
              closeLabel={commonMessages.action_close()}
              hourLabel={commonMessages.clock_hour()}
              minuteLabel={commonMessages.clock_minute()}
              secondLabel={commonMessages.clock_second()}
              monthLabel={commonMessages.calendar_month()}
              yearLabel={commonMessages.calendar_year()}
              localeTag={locale}
            />
            {quick.length > 0 && (
              <div {...stylex.props(styles.quick)}>
                {quick.map(([one, label]) => (
                  <button
                    key={one}
                    type="button"
                    aria-pressed={at === one}
                    title={moment(Date.parse(one))}
                    onClick={() => setAt(one)}
                    {...stylex.props(styles.quickKey, at === one && styles.quickOn)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            <ZoneNote at={at} />
          </div>
        )}
        {unscored !== null && (
          <div role="alert" data-testid="publication-unscored" {...stylex.props(styles.failed)}>
            <p {...stylex.props(styles.failedTitle)}>
              {m.error_unscored({ total: unscored.total })}
            </p>
            <ul {...stylex.props(styles.failedList)}>
              {unscored.people.map((person, at) => (
                <li key={at} {...stylex.props(styles.failedRow)}>
                  <span {...stylex.props(styles.failedWho)}>{person.displayName}</span>
                  <span {...stylex.props(styles.failedWhat)}>
                    {person.items.join(commonMessages.list_separator())}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </FormDialog>
  )
}
