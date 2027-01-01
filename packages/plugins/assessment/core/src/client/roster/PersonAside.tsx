import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useList } from '@qualy/web-i18n'
import { Button } from '@qualy/ui/button'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '@qualy/web-runtime/when'
import { ClaimName } from '../claims/ClaimName.tsx'
import { ClaimRing } from '../claims/ClaimRing.tsx'
import { stepWord } from '../claims/words.ts'
import { RING_OF, standingWord } from '../round-claims/standing.ts'
import type { ClaimDto } from '../round-claims/use-round-claims.ts'
import { useStandingAside } from '../round-claims/use-standing-aside.ts'
import { moveSaid, PERSON_CHANGE } from './change-words.ts'
import type { MemberDto } from './use-roster.ts'
import { PersonKey } from '../people/PersonKey.tsx'
import * as m from '#messages'

// What is going on with somebody: the claims that wait, on whom and since
// when, and how they came onto the roster and what was done about it since.

/** as many of them as are read at a glance */
const FEW = 7

const styles = stylex.create({
  section: { marginBlockEnd: 26 },
  title: {
    margin: 0,
    marginBlockEnd: 6,
    fontSize: 13,
    lineHeight: '20px',
    fontWeight: 600,
  },
  many: { marginInlineStart: 6, fontWeight: 400, color: tokens.mutedForeground },
  one: {
    display: 'flex',
    boxSizing: 'border-box',
    width: 'calc(100% + 16px)',
    gap: 10,
    marginInline: -8,
    padding: 8,
    borderRadius: 9,
    textAlign: 'start',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  ring: { marginBlockStart: 3 },
  words: { minWidth: 0, flexGrow: 1 },
  under: {
    display: 'flex',
    gap: 8,
    fontSize: 12.5,
    lineHeight: '19px',
  },
  state: { flexShrink: 0, maxWidth: '60%', fontWeight: 500 },
  cut: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  due: { color: tokens.warningForeground },
  quiet: { minWidth: 0, color: tokens.mutedForeground },
  aside: {
    flexShrink: 0,
    marginInlineStart: 'auto',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  rest: {
    height: { default: 32, [breakpoints.phone]: 44 },
    marginInlineStart: -8,
    paddingInline: 8,
    fontSize: 13,
    fontWeight: 400,
    color: tokens.surfaceMutedForeground,
  },
  // ---- how they came onto the roster ----
  record: { margin: 0, marginBlockStart: 10, padding: 0, listStyle: 'none' },
  act: { position: 'relative', paddingBlockEnd: 16, paddingInlineStart: 24 },
  thread: {
    position: 'absolute',
    insetInlineStart: 4.25,
    insetBlockStart: 14,
    insetBlockEnd: -7,
    width: 1.5,
    backgroundColor: tokens.border,
  },
  dot: {
    boxSizing: 'border-box',
    position: 'absolute',
    insetInlineStart: 0,
    insetBlockStart: 6,
    width: 10,
    height: 10,
    borderRadius: '50%',
    borderWidth: 2,
    borderStyle: 'solid',
    borderColor: `color-mix(in oklab, ${tokens.foreground} 28%, transparent)`,
    backgroundColor: tokens.background,
  },
  dotNow: { borderColor: tokens.foreground, backgroundColor: tokens.foreground },
  line: { display: 'flex', alignItems: 'baseline', gap: 10 },
  did: { fontWeight: 500 },
  at: {
    flexShrink: 0,
    marginInlineStart: 'auto',
    fontSize: 12.5,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  by: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 10,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
  why: { minWidth: 0, overflowWrap: 'anywhere', textWrap: 'var(--q-tidy-wrap)' },
})

function Waiting({
  claims,
  reviewers,
  now,
  onOpen,
}: {
  claims: readonly ClaimDto[]
  reviewers: MemberDto['reviewers']
  now: number
  onOpen: (entryId: string) => void
}) {
  const [all, setAll] = useState(false)
  const listed = useList()
  const asideOf = useStandingAside()
  const shown = all ? claims : claims.slice(0, FEW)
  const names = new Map(reviewers.map((one) => [one.entryId, one.names]))
  return (
    <section data-testid="person-waits" {...stylex.props(styles.section)}>
      <h3 {...stylex.props(styles.title)}>
        {m.people_open()}
        <span {...stylex.props(styles.many)}>{m.queue_many({ count: claims.length })}</span>
      </h3>
      {shown.map((claim) => {
        const waits = claim.state !== 'review'
        const who = names.get(claim.entryId) ?? []
        const aside = claim.state === 'stuck' ? null : asideOf(claim, now, true)
        return (
          <button
            key={claim.entryId}
            type="button"
            data-claim={claim.entryId}
            onClick={() => onOpen(claim.entryId)}
            {...stylex.props(styles.one)}
          >
            <ClaimRing
              state={RING_OF[claim.state]}
              course={claim.total === 0 ? null : claim}
              size={16}
              xstyle={styles.ring}
            />
            <span {...stylex.props(styles.words)}>
              <ClaimName name={claim.name} question={claim.itemTitle} short />
              <span {...stylex.props(styles.under)}>
                <span {...stylex.props(styles.state, styles.cut, waits && styles.due)}>
                  {claim.state === 'review' && claim.step !== null
                    ? stepWord(claim.step, listed)
                    : standingWord(claim)}
                </span>
                {who.length > 0 && claim.state === 'review' && (
                  <span title={listed(who)} {...stylex.props(styles.quiet, styles.cut)}>
                    {listed(who)}
                  </span>
                )}
                {aside !== null && <span {...stylex.props(styles.aside)}>{aside.says}</span>}
              </span>
            </span>
          </button>
        )
      })}
      {claims.length > FEW && (
        <Button
          variant="ghost"
          onClick={() => setAll(!all)}
          className={stylex.props(styles.rest).className}
        >
          {all ? m.records_less() : m.people_restMany({ count: claims.length - FEW })}
        </Button>
      )}
    </section>
  )
}

function Record({ record }: { record: MemberDto['record'] }) {
  const when = useWhen()
  return (
    <section data-testid="person-record">
      <h3 {...stylex.props(styles.title)}>{m.people_record()}</h3>
      <ol {...stylex.props(styles.record)}>
        {record.map((act, at) => {
          const why =
            moveSaid(act) ??
            (act.kind === 'included'
              ? act.byUnit
                ? m.people_byUnit()
                : m.people_addedByName()
              : null)
          return (
            <li key={act.id} data-act={act.kind} {...stylex.props(styles.act)}>
              {at < record.length - 1 && <span aria-hidden {...stylex.props(styles.thread)} />}
              <span aria-hidden {...stylex.props(styles.dot, at === 0 && styles.dotNow)} />
              <div {...stylex.props(styles.line)}>
                <span {...stylex.props(styles.did)}>{PERSON_CHANGE[act.kind]()}</span>
                <span {...stylex.props(styles.at)}>{when.moment(Date.parse(act.at))}</span>
              </div>
              <div {...stylex.props(styles.by)}>
                <span>
                  {act.byName === null ? (
                    m.records_nobody()
                  ) : (
                    <PersonKey
                      who={{ name: act.byName, userId: act.byId }}
                      role={m.person_doer()}
                    />
                  )}
                </span>
                {why !== null && <span {...stylex.props(styles.why)}>{why}</span>}
                {act.reason !== null && <span {...stylex.props(styles.why)}>{act.reason}</span>}
              </div>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

export function PersonAside({
  member,
  waits,
  now,
  onOpen,
}: {
  member: MemberDto
  waits: readonly ClaimDto[]
  now: number
  onOpen: (entryId: string) => void
}) {
  return (
    <>
      {waits.length > 0 && (
        <Waiting claims={waits} reviewers={member.reviewers} now={now} onOpen={onOpen} />
      )}
      <Record record={member.record} />
    </>
  )
}
