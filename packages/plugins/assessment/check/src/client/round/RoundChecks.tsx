'use client'
import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import type { RoundSettingContext } from '@qualy/plugin-assessment/surfaces'
import { ConfirmDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { ToldNote } from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import { OutlineForm, Waits } from '@qualy/ui/outline'
import { Switch } from '@qualy/ui/switch'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import {
  LoadFailure,
  PageLink,
  useApi,
  useApiMutation,
  useApiQuery,
  useLoadFailure,
  usePageHref,
} from '@qualy/web-runtime'
import { useWhen } from '@qualy/web-runtime/when'
import { checkApi, type Policy, roundRead } from '../api.ts'
import { ChooseRounds } from './ChooseRounds.tsx'
import { refusalWords } from '../refusal-words.ts'
import { TermsKey } from '../terms/Terms.tsx'
import { usePolicy } from './use-policy.ts'
import * as m from '#messages'

// Whether claims of a round are held against their material by a model, for
// whoever runs it: the switch, until when it may be turned on, and once it is
// on, whether they are held against one another as well and against which
// other rounds, how many people agreed and how many claims were looked at.

/** what is decided at once: whether there is any of it, and which rounds claims are held against */
interface Wanted {
  readonly enabled: boolean
  readonly repeats: { readonly batchIds: readonly string[] } | null
}

/** where an institution says what a model may be asked, for whoever decides that */
const AI = 'llm/tenant'

const styles = stylex.create({
  panel: {
    maxWidth: 560,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
  },
  top: { display: 'flex', alignItems: 'center', gap: 16, fontWeight: 600 },
  // the switch keeps room around itself for a thumb; the edge is the track's
  switch: { display: 'flex', marginInlineStart: 'auto', marginInlineEnd: -7 },
  says: {
    margin: 0,
    marginBlockStart: 2,
    color: tokens.surfaceMutedForeground,
    textWrap: 'pretty',
  },
  note: { marginBlockStart: 16 },
  part: {
    marginBlockStart: 22,
    paddingBlockStart: 16,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  partHead: {
    display: 'flex',
    alignItems: 'baseline',
    gap: 8,
    margin: 0,
    marginBlockEnd: 10,
    fontSize: 14,
    fontWeight: 600,
  },
  whole: { fontSize: 13, fontWeight: 400, color: tokens.mutedForeground },
  bar: { display: 'flex', height: 8, gap: 2, overflow: 'hidden', borderRadius: 4 },
  piece: (share: number) => ({ flexGrow: share, flexBasis: 0 }),
  agreed: { backgroundColor: marks.settled },
  declined: { backgroundColor: marks.past },
  open: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 14%, transparent)` },
  legend: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 26,
    rowGap: 6,
    marginBlockStart: 11,
    fontVariantNumeric: 'tabular-nums',
  },
  one: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 8,
    color: tokens.surfaceMutedForeground,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  many: { fontWeight: 600, color: tokens.foreground },
  facts: {
    display: 'grid',
    gridTemplateColumns: 'minmax(84px, max-content) minmax(0, 1fr)',
    columnGap: 16,
    rowGap: 9,
    margin: 0,
    marginBlockStart: 16,
    paddingBlockStart: 14,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  range: { marginBlockStart: 12, paddingBlockStart: 0, borderBlockStartWidth: 0 },
  ranged: { display: 'flex', flexWrap: 'wrap', columnGap: 12 },
  rounds: {
    margin: 0,
    marginBlockStart: 4,
    padding: 0,
    listStyle: 'none',
    color: tokens.surfaceMutedForeground,
  },
  fact: { display: 'contents' },
  what: { color: tokens.mutedForeground },
  value: { margin: 0, textWrap: 'pretty' },
})

/** what people of the round said to it, as far as they have said anything */
function Choices({ policy, people }: { readonly policy: Policy; readonly people: number }) {
  const { agreed, declined } = policy
  const all = Math.max(people, agreed + declined)
  const kinds = [
    [m.choice_agreed(), agreed, styles.agreed],
    [m.choice_declined(), declined, styles.declined],
    [m.choice_open(), all - agreed - declined, styles.open],
  ] as const
  return (
    <section {...stylex.props(styles.part)}>
      <h3 {...stylex.props(styles.partHead)}>
        {m.round_choices()}
        <span {...stylex.props(styles.whole)}>{m.round_people({ count: all })}</span>
      </h3>
      <div aria-hidden {...stylex.props(styles.bar)}>
        {kinds.map(([name, many, tone]) =>
          many === 0 ? null : <span key={name} {...stylex.props(styles.piece(many), tone)} />,
        )}
      </div>
      <div {...stylex.props(styles.legend)}>
        {kinds.map(([name, many, tone]) => (
          <span key={name} {...stylex.props(styles.one)}>
            <span aria-hidden {...stylex.props(styles.dot, tone)} />
            {name}
            <span {...stylex.props(styles.many)}>{m.number({ count: many })}</span>
          </span>
        ))}
      </div>
    </section>
  )
}

export default function RoundChecks({ context }: { context: RoundSettingContext }) {
  const { batch, editable, draw } = context
  const read = usePolicy(batch.id)
  const failure = useLoadFailure()
  const when = useWhen()
  const { assessmentCheck } = useApi(checkApi)
  const query = useApiQuery(checkApi).assessmentCheck
  const queryClient = useQueryClient()
  const [leaving, setLeaving] = useState(false)
  const settings = usePageHref(AI)
  const key = query.getCheckPolicy.key(roundRead(batch.id))
  const [choosing, setChoosing] = useState(false)
  const turn = useApiMutation({
    mutationFn: (payload: Wanted) =>
      assessmentCheck.putCheckPolicy({ ...roundRead(batch.id), payload }),
    onSuccess: (policy) => {
      setLeaving(false)
      setChoosing(false)
      queryClient.setQueryData<Policy>(key, policy)
    },
    onError: (error) => void toast.error(refusalWords(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  })

  const policy = read.data
  if (policy === undefined) {
    return draw({
      children: read.isError ? (
        <LoadFailure
          size="section"
          failure={failure.of(read.error)}
          onRetry={() => void read.refetch()}
          retrying={read.isFetching}
        />
      ) : (
        <Waits label={m.round_title()}>
          <OutlineForm rows={2} />
        </Waits>
      ),
    })
  }
  const { enabled, open, mayEnable, filing, checked, failed } = policy
  const rounds = policy.repeats?.rounds ?? []
  const stands: Wanted = {
    enabled,
    repeats: policy.repeats && { batchIds: rounds.map(({ id }) => id) },
  }
  // a switch stands where it was put while the answer is on its way
  const wanted = turn.isPending ? turn.variables : stands
  const on = wanted.enabled
  const from = policy.filingFrom === null ? null : when.moment(Date.parse(policy.filingFrom))
  const facts: readonly (readonly [string, ReactNode])[] = enabled
    ? [
        [
          m.round_checked(),
          failed === 0
            ? m.round_checkedSays({ count: checked })
            : m.round_checkedAndNot({ count: checked, failed }),
        ],
        [m.round_stop(), filing ? m.round_stopAnytime() : m.round_stopBefore()],
        [m.terms_forPeople(), <TermsKey key="terms" terms={policy.terms} side="bottom" />],
      ]
    : [
        ...(filing
          ? []
          : ([
              [m.round_until(), from === null ? m.round_untilOpen() : m.round_untilSays({ from })],
            ] as const)),
        [m.terms_forPeople(), <TermsKey key="terms" terms={policy.terms} side="bottom" />],
      ]
  return draw({
    children: (
      <div {...stylex.props(styles.panel)}>
        <div {...stylex.props(styles.top)}>
          {m.round_switch()}
          <span {...stylex.props(styles.switch)}>
            <Switch
              checked={on}
              disabled={!editable || turn.isPending || (!enabled && !mayEnable)}
              aria-label={m.round_switch()}
              onCheckedChange={(next) =>
                next ? turn.mutate({ ...stands, enabled: true }) : setLeaving(true)
              }
            />
          </span>
        </div>
        <p {...stylex.props(styles.says)}>{m.round_says()}</p>
        {!open ? (
          <div {...stylex.props(styles.note)}>
            <ToldNote
              {...(settings === undefined
                ? {}
                : {
                    act: (
                      <Button variant="outline" size="sm" asChild>
                        <PageLink page={AI}>{m.round_openSettings()}</PageLink>
                      </Button>
                    ),
                  })}
            >
              {m.round_shut()}
            </ToldNote>
          </div>
        ) : (
          !enabled &&
          !mayEnable && (
            <div {...stylex.props(styles.note)}>
              <ToldNote>{m.round_late({ from: from ?? '' })}</ToldNote>
            </div>
          )
        )}
        {enabled && open && (
          <section data-testid="check-repeats" {...stylex.props(styles.part)}>
            <div {...stylex.props(styles.top)}>
              {m.round_repeats()}
              <span {...stylex.props(styles.switch)}>
                <Switch
                  checked={wanted.repeats !== null}
                  disabled={!editable || turn.isPending}
                  aria-label={m.round_repeats()}
                  onCheckedChange={(next) =>
                    turn.mutate({ enabled, repeats: next ? { batchIds: [] } : null })
                  }
                />
              </span>
            </div>
            <p {...stylex.props(styles.says)}>{m.round_repeatsSays()}</p>
            {policy.repeats?.open === false && (
              <div data-testid="check-repeats-wait" {...stylex.props(styles.note)}>
                <ToldNote due>{m.round_repeatsWaits()}</ToldNote>
              </div>
            )}
            {policy.repeats !== null && (
              <dl {...stylex.props(styles.facts, styles.range)}>
                <div {...stylex.props(styles.fact)}>
                  <dt {...stylex.props(styles.what)}>{m.round_range()}</dt>
                  <dd {...stylex.props(styles.value)}>
                    <span {...stylex.props(styles.ranged)}>
                      <span>
                        {rounds.length === 0
                          ? m.round_rangeOwn()
                          : m.round_rangeMore({ count: rounds.length })}
                      </span>
                      {editable && (
                        <button
                          type="button"
                          onClick={() => setChoosing(true)}
                          {...stylex.props(linkStyles.link)}
                        >
                          {m.round_rangeChange()}
                        </button>
                      )}
                    </span>
                    {rounds.length > 0 && (
                      <ul {...stylex.props(styles.rounds)}>
                        {rounds.map(({ id, name }) => (
                          <li key={id}>{name}</li>
                        ))}
                      </ul>
                    )}
                  </dd>
                </div>
              </dl>
            )}
          </section>
        )}
        {enabled && <Choices policy={policy} people={batch.people} />}
        {open && (
          <dl {...stylex.props(styles.facts)}>
            {facts.map(([name, value]) => (
              <div key={name} {...stylex.props(styles.fact)}>
                <dt {...stylex.props(styles.what)}>{name}</dt>
                <dd {...stylex.props(styles.value)}>{value}</dd>
              </div>
            ))}
          </dl>
        )}
        <ConfirmDialog
          open={leaving}
          tone="destructive"
          title={m.round_stopTitle()}
          description={m.round_stopSays()}
          confirmLabel={m.round_stop()}
          cancelLabel={m.action_cancel()}
          pending={turn.isPending}
          onCancel={() => setLeaving(false)}
          onConfirm={() => turn.mutate({ ...stands, enabled: false })}
        />
        <ChooseRounds
          batchId={batch.id}
          open={choosing}
          first={rounds.map(({ id }) => id)}
          saving={turn.isPending}
          onClose={() => setChoosing(false)}
          onChoose={(batchIds) => turn.mutate({ enabled, repeats: { batchIds } })}
        />
      </div>
    ),
  })
}
