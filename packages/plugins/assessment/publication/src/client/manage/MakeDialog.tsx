import { useEffect, useId, useState } from 'react'
import type { Effect } from 'effect'
import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { useClockZone, useWhen } from '@qualy/web-runtime/when'
import { ZoneNote } from '@qualy/plugin-assessment/client/round'
import { useLocale } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation, useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import type { ApiError } from '@qualy/web-runtime/api'
import { useQuery } from '@qualy/web-runtime/query'
import { AsyncSection, Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { DateTimePicker } from '@qualy/ui/date-time-picker'
import { Input } from '@qualy/ui/input'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { Bone, Wave } from '@qualy/ui/outline'
import { publicationApi, type PublicationDetail, type PublicationSummary } from '../api.ts'
import { sayFailure } from '../refusals.ts'
import { MomentSlide } from './MomentSlide.tsx'
import * as m from '#messages'

// Making a publication, or a draft's copy again: as of which moment, chosen
// along the round, and what of it would be counted then and what left out.

const styles = stylex.create({
  form: { display: 'flex', flexDirection: 'column', gap: 18 },
  picks: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  picksName: { marginInlineEnd: 8, fontWeight: 500 },
  pick: {
    minHeight: { default: 30, [breakpoints.phone]: 40 },
    paddingInline: 11,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: 8,
    fontSize: 13,
    backgroundColor: { default: tokens.surface, ':hover': tokens.surfaceInset },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  pickOn: {
    borderColor: tokens.foreground,
    backgroundColor: { default: tokens.surfaceMuted, ':hover': tokens.surfaceMuted },
  },
  moment: {
    marginBlockStart: -6,
    paddingBlock: '14px 12px',
    paddingInline: 18,
    borderRadius: 12,
    backgroundColor: tokens.surfaceMuted,
  },
  line: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 14 },
  picker: { width: 248, maxWidth: '100%' },
  about: { marginInlineStart: 'auto', fontSize: 13, color: tokens.mutedForeground },
  facts: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'repeat(5, minmax(0, 1fr))',
      [breakpoints.phone]: 'repeat(2, minmax(0, 1fr))',
    },
    gap: 12,
    margin: 0,
  },
  factName: { fontSize: 13, color: tokens.mutedForeground },
  factSays: {
    margin: 0,
    fontSize: 18,
    lineHeight: '28px',
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
  },
  factWaits: {
    display: 'flex',
    height: 48,
    flexDirection: 'column',
    justifyContent: 'space-evenly',
  },
  // as tall as the scale of the round stands in it
  momentWaits: { boxSizing: 'border-box', minHeight: 256 },
  stale: { opacity: 0.55 },
  due: { color: tokens.warningForeground },
  like: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 12,
    paddingBlockStart: 16,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  likeName: { flexGrow: 1, fontWeight: 500 },
  foot: { display: 'flex', width: '100%', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  warn: { minWidth: 0, flexGrow: 1, flexBasis: 160, fontSize: 13, color: tokens.warningForeground },
  // ---- some of them could not be added up ----
  failed: {
    paddingBlock: 12,
    paddingInline: 14,
    borderRadius: tokens.radiusMd,
    fontSize: 13.5,
    backgroundColor: `color-mix(in oklab, ${tokens.danger} 8%, transparent)`,
  },
  failedTitle: { margin: 0, fontWeight: 500, color: tokens.danger },
  failedList: { maxHeight: 176, margin: 0, marginBlockStart: 8, padding: 0, overflowY: 'auto' },
  failedRow: { display: 'flex', flexWrap: 'wrap', columnGap: 12, paddingBlock: 3 },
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
type Unscored = Extract<MakeFailure, { readonly _tag: 'ASSESSMENT_PUBLICATION_UNSCORED' }>

/** what is asked for follows the knob once it rests */
function useRested<T>(value: T, ms: number): T {
  const [rested, setRested] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setRested(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return rested
}

/** as many of the stages before this one as there is room to name */
const PICKS = 3

/** choosing the moment, before it is known what there is to choose from */
function MomentOutline() {
  return (
    <div {...stylex.props(styles.form)}>
      <div {...stylex.props(styles.picks)}>
        <span {...stylex.props(styles.picksName)}>{m.fact_asOf()}</span>
        {[76, 128, 128, 128].map((wide, at) => (
          <Wave key={at} at={at}>
            <Bone w={wide} h={30} />
          </Wave>
        ))}
      </div>
      <div {...stylex.props(styles.moment, styles.momentWaits)}>
        <Wave at={1}>
          <Bone w={248} h={36} />
        </Wave>
      </div>
      <div {...stylex.props(styles.facts)}>
        {[52, 60, 44, 44, 84].map((wide, at) => (
          <Wave key={at} at={at + 2} xstyle={styles.factWaits}>
            <Bone w={wide} h={11} />
            <Bone w={72} h={18} />
          </Wave>
        ))}
      </div>
    </div>
  )
}

export function MakeDialog({
  open,
  batchId,
  again,
  all,
  onClose,
  onMade,
}: {
  open: boolean
  batchId: string
  /** the draft that is made again, when it is not a new one */
  again?: PublicationDetail | undefined
  /** the ones there are, which name the next and may lend it their settings */
  all: readonly PublicationSummary[]
  onClose: () => void
  onMade: (publication: PublicationDetail) => void
}) {
  const id = useId()
  const api = useApi(publicationApi)
  const query = useApiQuery(publicationApi).assessmentPublication
  const queryClient = useQueryClient()
  const failures = useLoadFailure()
  const locale = useLocale()
  const zone = useClockZone()
  const { moment } = useWhen()
  const [name, setName] = useState(() => m.make_nameDefault({ count: all.length + 1 }))
  // a draft is made again as of the moment it was of, until another is chosen
  const [at, setAt] = useState<number | null>(again === undefined ? null : Date.parse(again.asOf))
  const last = all[0]
  const [like, setLike] = useState<'last' | 'usual'>('last')
  const [unscored, setUnscored] = useState<Unscored | null>(null)

  const moments = useQuery({
    ...query.getMoments.queryOptions({ params: { batchId } }),
    staleTime: 60_000,
  })
  const span = moments.data?.span ?? null
  const asked = useRested(at === null ? null : new Date(at).toISOString(), 220)
  const counts = useQuery({
    ...query.getMomentCounts.queryOptions({
      params: { batchId },
      query: asked === null ? {} : { at: asked },
    }),
    staleTime: 30_000,
    placeholderData: (previous) => previous,
    enabled: span !== null,
  })
  const moves = useQuery({
    ...query.getMomentMoves.queryOptions({ params: { batchId }, query: { at: asked ?? '' } }),
    staleTime: 30_000,
    enabled: span !== null && asked !== null,
  })
  const settled =
    !counts.isPlaceholderData &&
    (at === null) === (asked === null) &&
    (at === null || new Date(at).toISOString() === asked)
  const count = counts.data
  const waits = moments.isPending || (span !== null && counts.isPending)

  const make = useApiMutation({
    mutationFn: (): Effect.Effect<Made, MakeFailure> => {
      const asOf = at === null ? null : new Date(at).toISOString()
      return again === undefined
        ? api.assessmentPublication.makePublication({
            params: { batchId },
            payload: {
              name: name.trim(),
              asOf,
              like: last !== undefined && like === 'last' ? last.id : null,
            },
          })
        : api.assessmentPublication.remakePublication({
            params: { publicationId: again.id },
            payload: { asOf, contentHash: again.contentHash },
          })
    },
    onMutate: () => setUnscored(null),
    onSuccess: ({ publication }) => {
      toast.success(again === undefined ? m.make_done() : m.make_againDone())
      void queryClient.invalidateQueries({ queryKey: query.key() })
      onMade(publication)
    },
    onError: (error) => {
      if (error._tag === 'ASSESSMENT_PUBLICATION_UNSCORED') setUnscored(error)
      else toast.error(sayFailure(error))
    },
  })

  const from = span === null ? 0 : Date.parse(span.from)
  const to = span === null ? 0 : Date.parse(span.to)
  // the moments people reach for: where a stage began, exactly
  const picks = (span?.stages ?? [])
    .flatMap(({ name: stage, startsAt }) => {
      const began = startsAt === null ? NaN : Date.parse(startsAt)
      return began > from && began < to ? [{ at: began, name: m.make_stageBegan({ stage }) }] : []
    })
    .slice(-PICKS)
    .toReversed()
  const pick = (value: number | null, says: string) => (
    <button
      key={String(value)}
      type="button"
      aria-pressed={at === value}
      title={value === null ? undefined : moment(value)}
      onClick={() => setAt(value)}
      {...stylex.props(styles.pick, at === value && styles.pickOn)}
    >
      {says}
    </button>
  )
  const claims = (many: number) => m.check_claims({ count: many })
  const moved = at === null ? 0 : moves.data?.people
  const facts =
    count === undefined
      ? []
      : [
          { name: m.ring_people(), says: m.units_people({ count: count.people }), due: false },
          { name: m.make_counted(), says: claims(count.counted), due: false },
          { name: m.claim_reviewing(), says: claims(count.reviewing), due: count.reviewing > 0 },
          { name: m.claim_draft(), says: claims(count.unsent), due: false },
          {
            name: m.make_moved(),
            says: moved === undefined ? m.make_counting() : m.units_people({ count: moved }),
            due: (moved ?? 0) > 0,
          },
        ]
  const ready = span !== null && (again !== undefined || name.trim() !== '')

  return (
    <FormDialog
      open={open}
      waits={waits}
      size="large"
      title={again === undefined ? m.make_title() : m.make_againTitle()}
      restfulFocus
      onClose={make.isPending ? () => {} : onClose}
      footer={
        <div {...stylex.props(styles.foot)}>
          <span role="status" {...stylex.props(styles.warn)}>
            {count !== undefined && settled && count.reviewing > 0
              ? m.make_reviewing({ count: count.reviewing })
              : ''}
          </span>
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
        </div>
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
        <AsyncSection
          pending={waits}
          error={moments.isError ? failures.of(moments.error) : null}
          retrying={moments.isFetching}
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void moments.refetch()}
          skeleton={<MomentOutline />}
        >
          {span === null ? (
            <p {...stylex.props(styles.warn)}>{m.error_moment({ reason: 'roundNotBegun' })}</p>
          ) : (
            <>
              <div role="group" aria-labelledby={`${id}-when`} {...stylex.props(styles.picks)}>
                <span id={`${id}-when`} {...stylex.props(styles.picksName)}>
                  {m.fact_asOf()}
                </span>
                {pick(null, m.make_now())}
                {picks.map((one) => pick(one.at, one.name))}
              </div>
              <div {...stylex.props(styles.moment)}>
                <div {...stylex.props(styles.line)}>
                  <div {...stylex.props(styles.picker)}>
                    <DateTimePicker
                      id={`${id}-at`}
                      value={new Date(at ?? to).toISOString()}
                      onChange={(next) => {
                        const chosen = next === null ? to : Date.parse(next)
                        setAt(chosen >= to ? null : Math.max(from, chosen))
                      }}
                      placeholder={m.make_pick()}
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
                  </div>
                  <span {...stylex.props(styles.about)}>{m.moment_about()}</span>
                </div>
                <MomentSlide
                  from={from}
                  to={to}
                  steps={span.steps}
                  stages={span.stages}
                  at={at ?? to}
                  reviewing={settled && count !== undefined ? count.reviewing : null}
                  onMove={setAt}
                />
                <ZoneNote purpose="enter" at={at === null ? null : new Date(at).toISOString()} />
              </div>
              <dl aria-busy={!settled} {...stylex.props(styles.facts, !settled && styles.stale)}>
                {facts.map(({ name: what, says, due }) => (
                  <div key={what}>
                    <dt {...stylex.props(styles.factName)}>{what}</dt>
                    <dd {...stylex.props(styles.factSays, due && styles.due)}>{says}</dd>
                  </div>
                ))}
              </dl>
            </>
          )}
        </AsyncSection>
        {again === undefined && last !== undefined && (
          <div {...stylex.props(styles.like)}>
            <span {...stylex.props(styles.likeName)}>{m.tab_settings()}</span>
            <ToggleGroup
              aria-label={m.tab_settings()}
              size="sm"
              value={like}
              onValueChange={(next) => setLike(next === 'last' ? 'last' : 'usual')}
            >
              <ToggleGroupItem value="last">{m.make_like({ name: last.name })}</ToggleGroupItem>
              <ToggleGroupItem value="usual">{m.make_usual()}</ToggleGroupItem>
            </ToggleGroup>
          </div>
        )}
        {unscored !== null && (
          <div role="alert" data-testid="publication-unscored" {...stylex.props(styles.failed)}>
            <p {...stylex.props(styles.failedTitle)}>
              {m.error_unscored({ total: unscored.total })}
            </p>
            <ul {...stylex.props(styles.failedList)}>
              {unscored.people.map((person, index) => (
                <li key={index} {...stylex.props(styles.failedRow)}>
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
