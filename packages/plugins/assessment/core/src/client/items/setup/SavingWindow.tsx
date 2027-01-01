import { type ReactNode, useId, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { WorkBody, WorkWindow } from '@qualy/ui/work-window'
import { Written } from '@qualy/ui/written'
import { DeadlineChoice } from '../../deadline/DeadlineChoice.tsx'
import { deadlineSet, useDeadline, withinSent } from '../../deadline/use-deadline.ts'
import { useResponseRule } from '../../deadline/use-response-rule.ts'
import type { Asking } from '../editor/refusals.ts'
import { asked as askedOf, type ChangeEffects } from './impact.ts'
import { leafName, type SetupPart } from './parts.ts'
import type { Setup } from './setup.ts'
import { KeptChanges, PARTS } from './versions/Changed.tsx'
import { type Compared, useUnsaved } from './versions/use-versions.ts'
import * as m from '#messages'

// A save of a question that is in use: what it changes, and what whoever
// saves it has to say before it goes - what becomes of the claims there are,
// and why. All of it is asked at once, and only what this save needs.
//
// What happens to the claims the form cannot take any more and what happens
// to the reviews under way are asked apart: they have different right
// answers, and one choice for both would force a guess on one of them.

const styles = stylex.create({
  about: { fontSize: 14, color: tokens.surfaceMutedForeground, whiteSpace: 'nowrap' },
  what: {
    minHeight: 0,
    flexGrow: 1,
    overflowY: 'auto',
    paddingBlock: 18,
    paddingInline: 12,
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
  },
  whatTitle: {
    margin: 0,
    padding: '0 12px 8px',
    fontSize: 13,
    lineHeight: '20px',
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
  place: { padding: '8px 12px 10px' },
  placeKey: {
    display: 'flex',
    alignItems: 'baseline',
    gap: 9,
    padding: 0,
    borderWidth: 0,
    borderRadius: 4,
    fontFamily: 'inherit',
    fontSize: 14,
    lineHeight: '23px',
    color: 'inherit',
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  placeName: {
    fontWeight: 600,
    textDecorationLine: { default: 'none', [stylex.when.ancestor(':hover')]: 'underline' },
    textUnderlineOffset: 4,
  },
  many: { fontSize: 13, color: tokens.mutedForeground },
  names: {
    display: '-webkit-box',
    overflow: 'hidden',
    margin: 0,
    fontSize: 13,
    lineHeight: '21px',
    color: tokens.mutedForeground,
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 4,
  },
  how: {
    minHeight: 0,
    flexGrow: 1,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    paddingBlock: { default: '22px 28px', [breakpoints.phone]: '18px 28px' },
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
  },
  section: {
    marginBlockStart: { default: 22, ':first-child': 0 },
    paddingBlockStart: { default: 20, ':first-child': 0 },
    borderBlockStartWidth: { default: 1, ':first-child': 0 },
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  title: {
    margin: 0,
    fontSize: { default: 15, [breakpoints.phone]: 16 },
    lineHeight: '24px',
    fontWeight: 600,
    textWrap: 'var(--q-tidy-wrap)',
  },
  titleSays: {
    marginInlineStart: 10,
    fontSize: 13,
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
  note: {
    margin: 0,
    marginBlockStart: 6,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
  choices: { display: 'grid', gap: 2, marginBlockStart: 8, marginInline: -12 },
  choice: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    gap: 12,
    padding: { default: '8px 12px', [breakpoints.phone]: '11px 12px' },
    borderWidth: 0,
    borderRadius: 10,
    fontFamily: 'inherit',
    fontSize: 'inherit',
    lineHeight: '22px',
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  on: { fontWeight: 500 },
  dot: {
    width: 18,
    height: 18,
    boxSizing: 'border-box',
    flexShrink: 0,
    marginBlockStart: 2,
    borderRadius: '50%',
    boxShadow: `inset 0 0 0 1.5px color-mix(in oklab, ${tokens.foreground} 22%, transparent)`,
  },
  dotOn: { boxShadow: `inset 0 0 0 5.5px ${tokens.foreground}` },
  choiceSays: {
    display: 'block',
    fontSize: 13,
    lineHeight: '20px',
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
  under: { marginBlockStart: 10, marginInlineStart: 30 },
  underTitle: { margin: 0, fontSize: 'inherit', lineHeight: '24px', fontWeight: 500 },
  why: {
    marginBlockStart: 10,
    padding: '9px 12px 10px',
    borderRadius: 10,
    boxShadow: {
      default: `inset 0 0 0 1px ${tokens.border}`,
      ':focus-within': `inset 0 0 0 1.5px ${tokens.foreground}`,
    },
  },
  whyWords: { minHeight: 44, lineHeight: '22px' },
})

/** as long as the reason for a change may be */
const REASON_MOST = 500

interface Choice<Value extends string> {
  readonly value: Value
  readonly name: string
  readonly says?: string | undefined
}

function Choices<Value extends string>({
  label,
  value,
  choices,
  onPick,
}: {
  label: string
  value: Value
  choices: readonly Choice<Value>[]
  onPick: (value: Value) => void
}) {
  return (
    <div role="radiogroup" aria-label={label} {...stylex.props(styles.choices)}>
      {choices.map((one) => {
        const on = one.value === value
        return (
          <button
            key={one.value}
            type="button"
            role="radio"
            aria-checked={on}
            data-choice={one.value}
            onClick={() => onPick(one.value)}
            {...stylex.props(styles.choice, on && styles.on)}
          >
            <span aria-hidden {...stylex.props(styles.dot, on && styles.dotOn)} />
            <span>
              {one.name}
              {one.says !== undefined && (
                <span {...stylex.props(styles.choiceSays)}>{one.says}</span>
              )}
            </span>
          </button>
        )
      })}
    </div>
  )
}

const Section = ({
  title,
  testId,
  children,
}: {
  title: ReactNode
  testId: string
  children?: ReactNode
}) => (
  <section data-testid={testId} {...stylex.props(styles.section)}>
    <h3 {...stylex.props(styles.title)}>{title}</h3>
    {children}
  </section>
)

export function SavingWindow({
  setup,
  asking: { impact, reasonRequired },
  open,
}: {
  setup: Setup
  asking: Asking
  /** false while it goes away */
  open: boolean
}) {
  const { work, question, saving } = setup
  const needs = impact === null ? null : askedOf(impact)
  const id = useId()
  const [why, setWhy] = useState('')
  const [inReview, setInReview] = useState<'keep' | 'return'>('keep')
  const [approved, setApproved] = useState<'keep' | 'return'>('keep')
  const [rounds, setRounds] = useState<'keep' | 'reroute-blocked' | 'reroute-all'>('keep')
  const [landing, setLanding] = useState<'current-stage' | 'route-start'>('current-stage')
  // Which step a review stands at that the new way no longer has is never
  // guessed: whoever saves says whether it stays on the old one or begins anew.
  const [gone, setGone] = useState<'refuse' | 'restart-route'>('refuse')
  const deadline = useDeadline(useResponseRule(work.batchId) ?? null)
  const unsaved = useUnsaved(setup)

  const short = needs?.form === true && impact !== null ? impact.form : null
  const returning =
    short !== null &&
    ((inReview === 'return' && short.inReview.incompatible > 0) ||
      (approved === 'return' && short.approved.incompatible > 0))
  const route = needs?.review === true && impact !== null ? impact.review : null
  const scored = needs?.scoring === true && impact !== null ? impact.scoring : null
  const effects: ChangeEffects | undefined =
    impact === null
      ? undefined
      : {
          impactToken: impact.impactToken,
          ...(short === null
            ? {}
            : { form: { inReview, approved, ...(returning ? withinSent(deadline) : {}) } }),
          ...(route === null
            ? {}
            : {
                review: {
                  open: rounds,
                  landing,
                  missingCurrentStage: landing === 'route-start' ? 'restart-route' : gone,
                },
              }),
        }
  const next = (question.item?.currentRevision?.revisionNo ?? 0) + 1
  const reason = why.trim()
  /** how long whoever gets something back has for it, under the choice that sends it */
  const within = returning && deadline !== null && (
    <div {...stylex.props(styles.under)}>
      <DeadlineChoice
        deadline={deadline}
        overdue={m.deadline_overdueReturn()}
        noTime={m.deadline_noTimeToReturn({ min: deadline.rule.terms.min })}
      />
    </div>
  )
  const openShort = (short?.inReview.incompatible ?? 0) > 0
  const passedShort = (short?.approved.incompatible ?? 0) > 0

  return (
    <WorkWindow
      open={open}
      // nothing to choose is nothing that grows under the reader
      fits={short === null && route === null}
      testId="saving-window"
      width="57.5rem"
      title={m.saving_title()}
      about={<span {...stylex.props(styles.about)}>{m.saving_as({ no: next })}</span>}
      onClose={saving.onStop}
    >
      <WorkBody
        first={{
          name: m.saving_what(),
          width: 300,
          body: (
            <div {...stylex.props(styles.what)}>
              <h3 {...stylex.props(styles.whatTitle)}>{m.saving_what()}</h3>
              {unsaved !== null && <Places setup={setup} compared={unsaved} />}
            </div>
          ),
        }}
        second={{
          name: m.saving_title(),
          body: (
            <div {...stylex.props(styles.how)}>
              {short !== null && openShort && (
                <Section
                  testId="saving-open"
                  title={m.saving_open({ count: short.inReview.incompatible })}
                >
                  <Choices
                    label={m.saving_open({ count: short.inReview.incompatible })}
                    value={inReview}
                    onPick={setInReview}
                    choices={[
                      { value: 'keep', name: m.saving_keepOpen() },
                      { value: 'return', name: m.saving_return() },
                    ]}
                  />
                  {inReview === 'return' && within}
                </Section>
              )}
              {short !== null && passedShort && (
                <Section
                  testId="saving-passed"
                  title={m.saving_passed({ count: short.approved.incompatible })}
                >
                  <Choices
                    label={m.saving_passed({ count: short.approved.incompatible })}
                    value={approved}
                    onPick={setApproved}
                    choices={[
                      { value: 'keep', name: m.saving_keepPassed() },
                      { value: 'return', name: m.saving_return(), says: m.saving_returnPassed() },
                    ]}
                  />
                  {approved === 'return' && !(openShort && inReview === 'return') && within}
                </Section>
              )}
              {route !== null && (
                <Section
                  testId="saving-route"
                  title={
                    route.blocked > 0
                      ? m.saving_route({ open: route.open, blocked: route.blocked })
                      : m.saving_routePlain({ open: route.open })
                  }
                >
                  <Choices
                    label={m.items_reviewChain()}
                    value={rounds}
                    onPick={setRounds}
                    choices={[
                      { value: 'keep', name: m.saving_routeKeep(), says: m.saving_routeKeepSays() },
                      ...(route.blocked > 0
                        ? [{ value: 'reroute-blocked' as const, name: m.saving_routeWaiting() }]
                        : []),
                      { value: 'reroute-all', name: m.saving_routeAll() },
                    ]}
                  />
                  {rounds !== 'keep' && (
                    <div {...stylex.props(styles.under)}>
                      <h4 {...stylex.props(styles.underTitle)}>{m.saving_landing()}</h4>
                      <Choices
                        label={m.saving_landing()}
                        value={landing}
                        onPick={setLanding}
                        choices={[
                          {
                            value: 'current-stage',
                            name: m.saving_landingHere(),
                            says:
                              route.pastChanged > 0
                                ? m.items_impactPastChanged({ count: route.pastChanged })
                                : m.saving_landingHereSays(),
                          },
                          { value: 'route-start', name: m.saving_landingStart() },
                        ]}
                      />
                      {landing === 'current-stage' && route.stageRemoved > 0 && (
                        <>
                          <h4 {...stylex.props(styles.underTitle)}>
                            {m.saving_gone({ count: route.stageRemoved })}
                          </h4>
                          <Choices
                            label={m.saving_gone({ count: route.stageRemoved })}
                            value={gone}
                            onPick={setGone}
                            choices={[
                              { value: 'refuse', name: m.saving_goneKeep() },
                              { value: 'restart-route', name: m.saving_goneStart() },
                            ]}
                          />
                        </>
                      )}
                    </div>
                  )}
                </Section>
              )}
              {scored !== null && (
                <Section
                  testId="saving-scored"
                  title={
                    scored.approved.total > 0
                      ? m.saving_scored({
                          total: scored.approved.total,
                          changed: scored.approved.amountChanged,
                        })
                      : m.saving_scoredEach()
                  }
                >
                  {scored.approved.baselineFailed > 0 && (
                    <p {...stylex.props(styles.note)}>
                      {m.saving_stuck({ count: scored.approved.baselineFailed })}
                    </p>
                  )}
                </Section>
              )}
              <Section
                testId="saving-why"
                title={
                  <label htmlFor={id}>
                    {m.saving_why()}
                    <span {...stylex.props(styles.titleSays)}>
                      {(reasonRequired ? m.saving_whyNeeded : m.saving_whyOptional)()}
                    </span>
                  </label>
                }
              >
                <div {...stylex.props(styles.why)}>
                  <Written
                    id={id}
                    value={why}
                    maxLength={REASON_MOST}
                    required={reasonRequired}
                    placeholder={m.saving_whyHint()}
                    xstyle={styles.whyWords}
                    onChange={setWhy}
                  />
                </div>
              </Section>
            </div>
          ),
        }}
        foot={{
          says:
            impact === null
              ? null
              : impact.review.open > 0
                ? m.saving_claims({
                    count: impact.review.open + impact.scoring.approved.total,
                    open: impact.review.open,
                  })
                : m.saving_claimsOnly({ count: impact.scoring.approved.total }),
          ready: false,
          key: m.entry_save(),
          disabled:
            saving.busy ||
            (reasonRequired && reason === '') ||
            (returning && !deadlineSet(deadline)),
          onAct: () => saving.onAnswer({ reason: reason === '' ? null : reason, effects }),
        }}
        onClose={saving.onStop}
      />
    </WorkWindow>
  )
}

/** what is changed, by the page it is changed on, each a way back to it */
function Places({ setup, compared }: { setup: Setup; compared: Compared }) {
  const { to, saving } = setup
  const go = (part: SetupPart) => {
    saving.onStop()
    to(part)
  }
  const place = (part: SetupPart, names: readonly string[]) =>
    names.length > 0 && (
      <section key={part} data-testid="saving-place" {...stylex.props(styles.place)}>
        <button
          type="button"
          onClick={() => go(part)}
          {...stylex.props(stylex.defaultMarker(), styles.placeKey)}
        >
          <span {...stylex.props(styles.placeName)}>{leafName(part)}</span>
          <span {...stylex.props(styles.many)}>{m.saving_places({ count: names.length })}</span>
        </button>
        <p {...stylex.props(styles.names)}>{names.join(m.items_listSeparator())}</p>
      </section>
    )
  const of = (part: SetupPart) =>
    compared.changes.flatMap((one) => (one.part === part ? [one.name] : []))
  return (
    <>
      {PARTS.map((part) => part !== 'basis' && place(part, of(part)))}
      {Object.keys(compared.now).length === 0 ? (
        place('basis', of('basis'))
      ) : (
        <KeptChanges
          setup={setup}
          compared={compared}
          draw={(changes) => place('basis', [...of('basis'), ...changes.map(({ name }) => name)])}
        />
      )}
    </>
  )
}
