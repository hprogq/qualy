import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useList } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiQuery, useLoadFailure, useRunApi } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { AsyncSection } from '@qualy/ui/admin'
import { initialsOf } from '@qualy/ui/initials'
import { Words } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useSettled } from '@qualy/ui/use-settled'
import { assessmentApi } from '../../api.ts'
import { ChoosePerson } from '../../people/ChoosePerson.tsx'
import type { StageDto } from '../dto.ts'
import type { StageDraft } from '../editor/draft/shape.ts'
import { reviewPolicyOf, stagesOn } from '../editor/draft/writing.ts'
import type { Previewed } from './previewed.ts'
import type { PreviewDesk } from './use-preview.ts'
import * as m from '#messages'

// Who would really review a claim to the question that one participant files:
// every step with the people who can take it there, as it stands now.

const styles = stylex.create({
  whom: {
    display: 'flex',
    boxSizing: 'border-box',
    width: 'calc(100% + 20px)',
    minHeight: 60,
    alignItems: 'center',
    gap: 12,
    marginInline: -10,
    paddingInline: 10,
    borderWidth: 0,
    borderRadius: 12,
    fontFamily: 'inherit',
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  face: {
    display: 'grid',
    width: 36,
    height: 36,
    flexShrink: 0,
    placeItems: 'center',
    borderRadius: '50%',
    fontSize: 12.5,
    lineHeight: 1,
    fontWeight: 500,
    backgroundColor: tokens.surfaceMuted,
  },
  who: { minWidth: 0, flexGrow: 1 },
  name: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: { default: 15, [breakpoints.phone]: 17 },
    lineHeight: '22px',
    fontWeight: 600,
  },
  unit: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: { default: 13, [breakpoints.phone]: 14.5 },
    lineHeight: '19px',
    color: tokens.surfaceMutedForeground,
  },
  change: {
    flexShrink: 0,
    fontSize: { default: 13, [breakpoints.phone]: 15 },
    color: tokens.surfaceMutedForeground,
    textDecorationLine: 'underline',
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 25%, transparent)`,
    textUnderlineOffset: 4,
  },
  way: {
    marginBlockStart: 18,
    paddingBlockStart: 20,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  wayName: {
    margin: 0,
    fontSize: { default: 15, [breakpoints.phone]: 17 },
    lineHeight: '22px',
    fontWeight: 600,
  },
  steps: { margin: 0, marginBlockStart: 14, padding: 0, listStyle: 'none' },
  step: {
    position: 'relative',
    display: 'flex',
    gap: 14,
    paddingBlockEnd: { default: 20, ':last-child': 0 },
  },
  ring: {
    display: 'grid',
    width: 24,
    height: 24,
    flexShrink: 0,
    placeItems: 'center',
    borderRadius: '50%',
    fontSize: 12,
    lineHeight: 1,
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
    boxShadow: `inset 0 0 0 2px color-mix(in oklab, ${tokens.foreground} 26%, ${tokens.surface})`,
  },
  rule: {
    position: 'absolute',
    insetInlineStart: 11,
    insetBlock: '28px 4px',
    width: 2,
    borderRadius: 1,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 11%, transparent)`,
  },
  words: { minWidth: 0 },
  stepName: {
    display: 'block',
    fontSize: { default: 13, [breakpoints.phone]: 14.5 },
    lineHeight: '19px',
    color: tokens.surfaceMutedForeground,
    overflowWrap: 'anywhere',
  },
  people: {
    display: 'block',
    fontSize: { default: 14.5, [breakpoints.phone]: 16 },
    lineHeight: '23px',
    fontWeight: 600,
    overflowWrap: 'anywhere',
  },
  how: {
    marginInlineStart: 8,
    fontSize: 13,
    fontWeight: 400,
    color: tokens.surfaceMutedForeground,
  },
  due: { color: tokens.warningForeground },
  quiet: {
    margin: 0,
    marginBlockStart: 10,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
  },
  none: {
    margin: 0,
    paddingBlock: 72,
    fontSize: 14,
    textAlign: 'center',
    color: tokens.surfaceMutedForeground,
  },
  bones: { display: 'grid', gap: 14, paddingBlockStart: 26 },
})

/** whether a step names somebody it can be taken by */
const saysWho = ({ kind, nodeTypeId, roleIds, roleId }: StageDraft): boolean =>
  kind === 'roleAt' ? nodeTypeId !== '' && roleIds.length > 0 : roleId !== ''

/** the first of the roster, who stands for everybody until somebody is chosen */
const useFirstPerson = (batchId: string, wanted: boolean) => {
  const query = useApiQuery(assessmentApi)
  return useQuery({
    ...query.assessment.listRoster.queryOptions({
      params: { batchId },
      query: { page: '1', limit: '1' },
    }),
    enabled: wanted,
    staleTime: 300_000,
  })
}

export function RoutePart({ question, desk }: { question: Previewed; desk: PreviewDesk }) {
  const { batchId, draft } = question
  const api = useApi(assessmentApi)
  const run = useRunApi()
  const failures = useLoadFailure()
  const [choosing, setChoosing] = useState(false)
  const first = useFirstPerson(batchId, desk.who === null)
  const top = first.data?.items[0]
  const who =
    desk.who ??
    (top === undefined ? null : { id: top.participantId, name: top.name, unit: top.unitName ?? '' })
  // a step that does not say who takes it yet is nothing to look anybody up by
  const policy = reviewPolicyOf({
    ...draft,
    stages: draft.stages.filter((step) => saysWho(step)),
  })
  // a step being set up is asked about once whoever does that has stopped
  const said = JSON.stringify(policy)
  const asked = useSettled(said, 400)
  const route = useQuery({
    queryKey: ['assessment', 'review-route-preview', batchId, who?.id, asked],
    queryFn: () =>
      run(
        api.assessment.previewReviewRoutes({
          params: { batchId },
          payload: { participantId: who!.id, policy },
        }),
      ),
    enabled: who !== null && asked === said,
    placeholderData: (before) => before,
    retry: false,
  })
  if (who === null)
    return first.isPending ? (
      <div aria-hidden {...stylex.props(styles.bones)}>
        <Words w={140} h={16} />
        <Words w={200} />
      </div>
    ) : (
      <p {...stylex.props(styles.none)}>{m.preview_noPeople()}</p>
    )
  const found = new Map((route.data?.stages ?? []).map((stage) => [stage.id, stage]))
  const ways = (['normal', 'escalation'] as const).filter(
    // nobody files, so nothing walks the ordinary way
    (way) => way === 'escalation' || draft.participant,
  )
  return (
    <div data-testid="preview-route">
      <button
        type="button"
        aria-haspopup="dialog"
        data-testid="preview-whom"
        onClick={() => setChoosing(true)}
        {...stylex.props(styles.whom)}
      >
        <span aria-hidden {...stylex.props(styles.face)}>
          {initialsOf(who.name)}
        </span>
        <span {...stylex.props(styles.who)}>
          <span {...stylex.props(styles.name)}>{who.name}</span>
          <span {...stylex.props(styles.unit)}>{m.preview_participant({ unit: who.unit })}</span>
        </span>
        <span {...stylex.props(styles.change)}>{m.preview_change()}</span>
      </button>
      <AsyncSection
        pending={route.isPending && !route.isError}
        error={route.isError && route.data === undefined ? failures.of(route.error) : null}
        retrying={route.isFetching}
        loadingLabel={commonMessages.state_loading()}
        retryLabel={commonMessages.action_retry()}
        onRetry={() => void route.refetch()}
        skeleton={
          <div aria-hidden {...stylex.props(styles.bones)}>
            {[120, 176, 148].map((width) => (
              <Words key={width} w={width} />
            ))}
          </div>
        }
      >
        {ways.map((way) => (
          <Way
            key={way}
            way={way}
            steps={stagesOn(draft, way)}
            found={found}
            note={way === 'escalation' && draft.participant ? m.preview_notAgain() : null}
          />
        ))}
      </AsyncSection>
      <ChoosePerson
        open={choosing}
        batchId={batchId}
        chosen={who.id}
        title={m.preview_choose()}
        onChoose={desk.setWho}
        onClose={() => setChoosing(false)}
      />
    </div>
  )
}

function Way({
  way,
  steps,
  found,
  note,
}: {
  way: 'normal' | 'escalation'
  steps: readonly StageDraft[]
  /** who takes each of them, as far as that is known */
  found: ReadonlyMap<string, StageDto>
  note: string | null
}) {
  const listed = useList()
  const name = (way === 'normal' ? m.question_first : m.question_again)()
  const saysOf = (step: StageDraft): { readonly says: ReactNode; readonly due?: true } => {
    if (!saysWho(step)) return { says: m.question_stepNobody(), due: true }
    const taken = found.get(step.key)
    // one that was added a moment ago
    if (taken === undefined) return { says: <Words w={96} /> }
    if (taken.skipped !== null) return { says: m.preview_skipped() }
    const people = taken.reviewers.map((one) => one.name)
    if (people.length === 0)
      return {
        says:
          taken.blockedReason === 'no-independent-reviewer'
            ? m.review_trackingConflict()
            : m.preview_nobody(),
        due: true,
      }
    const together = way === 'escalation' && step.participation === 'all'
    return {
      says: (
        <>
          {listed(people)}
          {people.length > 1 && (
            <span {...stylex.props(styles.how)}>
              {(together ? m.question_together : m.preview_anyone)()}
            </span>
          )}
        </>
      ),
    }
  }
  return (
    <section aria-label={name} {...stylex.props(styles.way)}>
      <h3 {...stylex.props(styles.wayName)}>{name}</h3>
      {steps.length === 0 ? (
        <p {...stylex.props(styles.quiet)}>
          {(way === 'normal' ? m.question_noFirst : m.question_noAgain)()}
        </p>
      ) : (
        <ol {...stylex.props(styles.steps)}>
          {steps.map((step, at) => {
            const { says, due = false } = saysOf(step)
            return (
              <li
                key={step.key}
                data-testid="preview-step"
                data-staffed={!due}
                {...stylex.props(styles.step)}
              >
                {at < steps.length - 1 && <span aria-hidden {...stylex.props(styles.rule)} />}
                <span aria-hidden {...stylex.props(styles.ring)}>
                  {at + 1}
                </span>
                <span {...stylex.props(styles.words)}>
                  <span {...stylex.props(styles.stepName)}>
                    {step.label.trim() === '' ? m.question_stepUnnamed() : step.label}
                  </span>
                  <span {...stylex.props(styles.people, due && styles.due)}>{says}</span>
                </span>
              </li>
            )
          })}
        </ol>
      )}
      {steps.length > 0 && note !== null && <p {...stylex.props(styles.quiet)}>{note}</p>}
    </section>
  )
}
