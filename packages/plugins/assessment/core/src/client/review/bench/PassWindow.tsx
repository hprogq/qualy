import { type ReactNode, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowRightIcon } from 'lucide-react'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useIsBelow } from '@qualy/ui/use-mobile'
import { useList } from '@qualy/web-i18n'
import { DraftNote } from '../DraftNote.tsx'
import type { ReviewDto } from '../dto.ts'
import { DecisionWindow, WhatFollows } from './DecisionWindow.tsx'
import { determinedAt, goTo } from './focus.ts'
import { revisitOf, stageWord, stepAfter } from './route.ts'
import type { Passing } from './use-passing.ts'
import type { WindowSpot } from './use-spot.ts'
import { Words } from './Words.tsx'
import { worthWords } from './worth-words.ts'
import * as m from '#messages'

// Passing a claim: what it is determined as and what that comes to, why where
// that is something else than was put to the reviewer, and a word for the
// participant if there is one.

const styles = stylex.create({
  values: {
    borderRadius: 10,
    backgroundColor: tokens.surfaceInset,
    boxShadow: `inset 0 0 0 1px ${tokens.divider}`,
  },
  value: {
    display: 'flex',
    alignItems: 'baseline',
    gap: 12,
    paddingBlock: 9,
    paddingInline: 14,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  // it is changed where it stands on the claim, a press away
  leads: {
    width: '100%',
    textAlign: 'start',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    borderStartStartRadius: { default: 0, ':first-child': 10 },
    borderStartEndRadius: { default: 0, ':first-child': 10 },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  name: { flexShrink: 0, maxWidth: '50%', color: tokens.mutedForeground },
  says: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'flex-end',
    columnGap: 6,
    textAlign: 'end',
  },
  // a long answer is told in a few lines: the whole of it stands on the claim
  few: {
    display: '-webkit-box',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 3,
    minWidth: 0,
    overflow: 'hidden',
    overflowWrap: 'anywhere',
  },
  was: { color: tokens.mutedForeground },
  // the arrow goes to the next line with what it leads to, never by itself
  becomes: { display: 'flex', minWidth: 0, alignItems: 'baseline', gap: 6 },
  arrow: {
    width: 14,
    height: 14,
    flexShrink: 0,
    alignSelf: 'center',
    color: tokens.mutedForeground,
  },
  now: { fontWeight: 500 },
  owed: { color: tokens.danger },
  problem: {
    display: 'block',
    flexBasis: '100%',
    fontSize: { default: 12.5, [breakpoints.phone]: 13 },
    lineHeight: '18px',
    color: tokens.danger,
  },
  worth: { display: 'flex', alignItems: 'baseline', gap: 16, paddingBlock: 9, paddingInline: 14 },
  worthName: { flexShrink: 0, fontWeight: 500 },
  worthSays: {
    marginInlineStart: 'auto',
    fontSize: 18,
    lineHeight: '24px',
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
  },
  worthQuiet: {
    minWidth: 0,
    fontSize: 14,
    lineHeight: '20px',
    fontWeight: 400,
    textAlign: 'end',
    overflowWrap: 'anywhere',
    color: tokens.mutedForeground,
  },
  worthBad: { color: tokens.danger },
})

function Values({ passing }: { passing: Passing }) {
  const { determination } = passing
  const phone = useIsBelow(768)
  const worth = worthWords(determination)
  return (
    <div data-testid="pass-values" {...stylex.props(styles.values)}>
      {determination.fields.map(({ id }) => {
        const problem = determination.problemOf(id)
        const changed = determination.changed.includes(id)
        const now = determination.saysNow(id)
        const line = (
          <>
            <span {...stylex.props(styles.name)}>{determination.nameOf(id)}</span>
            <span {...stylex.props(styles.says)}>
              {changed && (
                <span title={determination.saysFirst(id)} {...stylex.props(styles.few, styles.was)}>
                  {determination.saysFirst(id)}
                </span>
              )}
              <span {...stylex.props(styles.becomes)}>
                {changed && (
                  <ArrowRightIcon
                    role="img"
                    aria-label={m.bench_changedTo()}
                    {...stylex.props(styles.arrow)}
                  />
                )}
                <span
                  title={now}
                  {...stylex.props(styles.few, styles.now, problem !== undefined && styles.owed)}
                >
                  {now === '' ? m.claims_blank() : now}
                </span>
              </span>
              {typeof problem === 'string' && (
                <span {...stylex.props(styles.problem)}>{problem}</span>
              )}
            </span>
          </>
        )
        // in the hand the window lies over the claim it is about
        return phone || determination.locked ? (
          <div key={id} data-determination={id} {...stylex.props(styles.value)}>
            {line}
          </div>
        ) : (
          <button
            key={id}
            type="button"
            data-determination={id}
            title={m.bench_determineAt()}
            onClick={() => {
              const field = determinedAt(id)
              if (field !== null) goTo(field)
            }}
            {...stylex.props(styles.value, styles.leads)}
          >
            {line}
          </button>
        )
      })}
      <div {...stylex.props(styles.worth)}>
        <span {...stylex.props(styles.worthName)}>{m.bench_worth()}</span>
        <span
          data-testid="pass-worth"
          {...stylex.props(
            styles.worthSays,
            worth.tone !== 'figure' && styles.worthQuiet,
            worth.tone === 'bad' && styles.worthBad,
          )}
        >
          {worth.says}
        </span>
      </div>
    </div>
  )
}

export function PassWindow({
  review,
  passing,
  about,
  spot,
  caution,
  onClose,
  onConfirm,
}: {
  review: ReviewDto
  passing: Passing
  about: string
  spot: WindowSpot
  caution?: ReactNode
  onClose: () => void
  onConfirm: () => void
}) {
  const listed = useList()
  const { determination } = passing
  const next = stepAfter(review)
  const revisit = revisitOf(review)
  const changed = determination.changed.length > 0
  const concludes = review.actions.approvalConcludes || review.chain.route === 'normal'
  // the first to judge it changes what was filed, whoever comes after what was determined
  const againstFiled = !review.events.some((event) => event.recognition !== undefined)
  const opinion = useRef<HTMLTextAreaElement | null>(null)
  const why = useRef<HTMLTextAreaElement | null>(null)
  /** what it cannot be passed without: a value that is not determined yet, or why one was changed */
  const owed = () => {
    const field = determination.locked
      ? undefined
      : determination.fields.find(({ id }) => determination.problemOf(id) !== undefined)
    if (field !== undefined) return determinedAt(field.id)
    return changed && passing.why.trim() === '' ? why.current : null
  }
  const follows = !review.actions.approvalConcludes
    ? next === undefined
      ? m.bench_passOpinionLast()
      : (review.chain.route === 'normal' ? m.bench_passNext : m.bench_passOpinion)({
          step: stageWord(next, listed),
        })
    : revisit !== null
      ? m.bench_passRevisit({ kind: revisit })
      : m.bench_passSettles()
  return (
    <DecisionWindow
      act="approve"
      title={(concludes ? m.bench_pass : m.bench_passAgree)()}
      about={about}
      confirm={m.bench_pass()}
      ready={passing.ready}
      spot={spot}
      first={() => owed() ?? opinion.current}
      owed={owed}
      onClose={onClose}
      onConfirm={onConfirm}
    >
      <DraftNote draft={passing.draft} onDiscard={passing.startAgain} />
      {caution}
      <Values passing={passing} />
      {determination.locked && <WhatFollows>{m.review_recognitionLockedNote()}</WhatFollows>}
      {changed && (
        <Words
          required
          label={m.bench_why()}
          hint={(againstFiled ? m.bench_whyHint : m.bench_whyAgainHint)()}
          rows={2}
          boxRef={why}
          value={passing.why}
          onChange={passing.setWhy}
        />
      )}
      <Words
        label={m.bench_opinion()}
        hint={(concludes ? m.bench_passHint : m.bench_passOpinionHint)()}
        seenBy={(concludes ? m.bench_seenByParticipant : m.bench_seenByReviewers)()}
        rows={changed ? 2 : 3}
        boxRef={opinion}
        value={passing.comment}
        onChange={passing.setComment}
      />
      <WhatFollows>{follows}</WhatFollows>
    </DecisionWindow>
  )
}
