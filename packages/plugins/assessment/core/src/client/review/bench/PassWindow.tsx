import { type ReactNode, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowRightIcon } from 'lucide-react'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useIsBelow } from '@qualy/ui/use-mobile'
import { useList } from '@qualy/web-i18n'
import { points } from '../../claims/words.ts'
import { DraftNote } from '../DraftNote.tsx'
import type { ReviewDto } from '../dto.ts'
import { DecisionWindow, WhatFollows } from './DecisionWindow.tsx'
import { determinedAt, goTo } from './focus.ts'
import { revisitOf, stageWord, stepAfter } from './route.ts'
import type { Passing } from './use-passing.ts'
import type { WindowSpot } from './use-spot.ts'
import { Words } from './Words.tsx'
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
  says: { minWidth: 0, marginInlineStart: 'auto', textAlign: 'end', overflowWrap: 'anywhere' },
  was: { color: tokens.mutedForeground },
  arrow: {
    width: 14,
    height: 14,
    marginInline: 6,
    verticalAlign: -2,
    color: tokens.mutedForeground,
  },
  now: { fontWeight: 500 },
  owed: { color: tokens.warningForeground },
  problem: {
    display: 'block',
    fontSize: { default: 12.5, [breakpoints.phone]: 13 },
    lineHeight: '18px',
    color: tokens.warningForeground,
  },
  worth: { display: 'flex', alignItems: 'center', paddingBlock: 9, paddingInline: 14 },
  worthName: { fontWeight: 500 },
  worthSays: {
    marginInlineStart: 'auto',
    fontSize: 18,
    lineHeight: '24px',
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
  },
  worthQuiet: { fontSize: 14, fontWeight: 400, color: tokens.mutedForeground },
})

/** what the determination comes to, in the room a figure takes */
const worthWords = (
  preview: Passing['determination']['preview'],
): { readonly says: string; readonly figure: boolean } => {
  switch (preview.kind) {
    case 'amount':
      return { says: points(preview.amount), figure: true }
    case 'checking':
      return { says: m.bench_worthChecking(), figure: false }
    case 'refused':
    case 'issues':
      return { says: m.bench_worthRefused(), figure: false }
    case 'unavailable':
      return { says: m.bench_worthUnavailable(), figure: false }
    default:
      return { says: m.bench_worthOwed(), figure: false }
  }
}

function Values({ passing }: { passing: Passing }) {
  const { determination } = passing
  const phone = useIsBelow(768)
  const worth = worthWords(determination.preview)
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
                <>
                  <span {...stylex.props(styles.was)}>{determination.saysFirst(id)}</span>
                  <ArrowRightIcon
                    role="img"
                    aria-label={m.bench_changedTo()}
                    {...stylex.props(styles.arrow)}
                  />
                </>
              )}
              <span {...stylex.props(styles.now, problem !== undefined && styles.owed)}>
                {now === '' ? m.claims_blank() : now}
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
          {...stylex.props(styles.worthSays, !worth.figure && styles.worthQuiet)}
        >
          {worth.says}
        </span>
      </div>
      {determination.preview.kind === 'refused' && (
        <p {...stylex.props(styles.problem)}>{determination.preview.reason}</p>
      )}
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
      title={(review.actions.approvalConcludes || review.chain.route === 'normal'
        ? m.bench_pass
        : m.bench_passAgree)()}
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
          hint={m.bench_whyHint()}
          rows={2}
          boxRef={why}
          value={passing.why}
          onChange={passing.setWhy}
        />
      )}
      <Words
        label={m.bench_opinion()}
        hint={m.bench_opinionHint()}
        rows={changed ? 2 : 3}
        boxRef={opinion}
        value={passing.comment}
        onChange={passing.setComment}
      />
      <WhatFollows>{follows}</WhatFollows>
    </DecisionWindow>
  )
}
