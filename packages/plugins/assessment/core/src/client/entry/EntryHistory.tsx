import { RecognitionValues } from './RecognitionValues.tsx'
import { recognitionRows } from './recognition-values.ts'
import { sourceLabelOf } from './source.ts'
import { EntryFiles } from '../../attachment/contexts.ts'
import { AttachmentScope } from './AttachmentScope.tsx'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { formatDateTime, useLocale } from '@qualy/web-i18n'
import { type ReactNode } from 'react'
import { useQuery } from '@qualy/web-runtime/query'
import * as stylex from '@stylexjs/stylex'
import { useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { type ApiResult } from '@qualy/web-runtime/api'
import { type Message } from '@qualy/i18n-contract'

import { AsyncSection, SidePanel } from '@qualy/ui/admin'
import { Badge } from '@qualy/ui/badge'
import { Skeleton } from '@qualy/ui/skeleton'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { assessmentApi } from '../api.ts'

import { useBatchZone, yearOf } from '../batch/zone.ts'
import { AttachmentLink } from './AttachmentLink.tsx'
import { answerOf, displayValueOf, fieldsOf } from './model.ts'
import { ownReviewEventMessage, reviewEventMessage } from '../review/events.ts'
import * as commonMessages from '@qualy/web-i18n/messages'
import * as m from '#messages'

// The whole account of one claim, read the way records are read: newest
// first, all the way down - and grouped by the unit a reader actually
// reasons about, which is the review round.
//
// A round is a section, not a badge beside every line. Rounds run newest
// first; inside one, its own moments run newest first too, so the top of a
// section says how the round stands or ended and the bottom says how it
// began. Both ends are said in so many words - "this round began", "this
// round ended" - because a lifecycle a reader must infer from event
// wording is one they will infer wrongly. A policy re-route is one act
// that ends one round and opens the next: the old section closes with
// where the work went, the new one opens with where it came from, and the
// same administrator's act is never listed as two.

const styles = stylex.create({
  skeleton: {
    height: 160,
    width: '100%',
  },
  empty: {
    fontSize: 14,
    color: tokens.mutedForeground,
  },
  trail: {
    display: 'flex',
    flexDirection: 'column',
    gap: 20,
    fontSize: 14,
  },
  roundSection: {
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
  },
  headRow: {
    display: 'flex',
    alignItems: 'baseline',
    gap: 8,
  },
  roundTitle: {
    fontSize: 14,
    fontWeight: 600,
  },
  ongoingBadge: {
    borderColor: `color-mix(in oklab, ${tokens.success} 45%, transparent)`,
    color: tokens.successForeground,
  },
  thread: {
    marginLeft: 5,
    display: 'flex',
    flexDirection: 'column',
    borderLeftWidth: 1,
    borderLeftStyle: 'solid',
    borderLeftColor: tokens.border,
    paddingLeft: 20,
  },
  node: {
    position: 'relative',
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    gap: 6,
    paddingBottom: {
      default: 20,
      ':last-child': 4,
    },
  },
  dot: {
    position: 'absolute',
    top: 4,
    left: -25,
    width: 9,
    height: 9,
    borderRadius: '9999px',
    borderWidth: 1.5,
    borderStyle: 'solid',
  },
  dotAlert: {
    borderColor: tokens.danger,
    backgroundColor: tokens.danger,
  },
  dotStrong: {
    borderColor: tokens.foreground,
    backgroundColor: tokens.foreground,
  },
  dotPlain: {
    borderColor: tokens.mutedForeground,
    backgroundColor: tokens.background,
  },
  stack: {
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
  },
  lineTitle: {
    minWidth: 0,
    fontSize: 14,
  },
  lineAlert: {
    fontWeight: 600,
    color: tokens.danger,
  },
  spacer: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
  },
  lineWhen: {
    flexShrink: 0,
    fontSize: 12,
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  mark: {
    fontSize: 12,
    fontWeight: 500,
    color: tokens.mutedForeground,
  },
  quoted: {
    borderLeftWidth: 2,
    borderLeftStyle: 'solid',
    borderLeftColor: tokens.border,
    paddingLeft: 12,
    fontSize: 14,
    lineHeight: 1.625,
    textWrap: 'pretty',
  },
  quotedAlert: {
    borderLeftColor: `color-mix(in oklab, ${tokens.danger} 30%, transparent)`,
  },
  quietNote: {
    fontSize: 12,
    color: tokens.mutedForeground,
  },
  mutedInk: {
    color: tokens.mutedForeground,
  },
  reasonRow: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  plainBadge: {
    fontWeight: 400,
  },
  standingBadge: {
    flexShrink: 0,
    fontWeight: 400,
  },
  chipRow: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 6,
    borderRadius: tokens.radiusMd,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    paddingInline: 8,
    paddingBlock: 2,
    fontSize: 12,
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  chipKind: {
    color: tokens.mutedForeground,
  },
  card: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    borderRadius: tokens.radiusLg,
    backgroundColor: tokens.surfaceMuted,
    padding: 12,
  },
  // A field's name beside what was filed under it, the names one column as
  // wide as the longest of them needs, up to a limit past which a long name
  // wraps rather than being cut: a name that ends in "…" is a field nobody
  // can tell apart from its neighbour. On a phone the name stands over its
  // value, the way the claim's own details read.
  grid: {
    display: { default: 'grid', [breakpoints.phone]: 'flex' },
    flexDirection: { default: null, [breakpoints.phone]: 'column' },
    gridTemplateColumns: 'fit-content(9rem) minmax(0, 1fr)',
    columnGap: 16,
    rowGap: { default: 8, [breakpoints.phone]: 10 },
    fontSize: 14,
    lineHeight: 1.5,
  },
  gridRow: {
    gridColumn: 'span 2',
    display: { default: 'grid', [breakpoints.phone]: 'flex' },
    flexDirection: { default: null, [breakpoints.phone]: 'column' },
    gap: { default: null, [breakpoints.phone]: 2 },
    gridTemplateColumns: 'subgrid',
  },
  term: {
    minWidth: 0,
    overflowWrap: 'anywhere',
    textWrap: 'pretty',
    color: tokens.mutedForeground,
  },
  detail: {
    minWidth: 0,
    overflowWrap: 'anywhere',
  },
  softNote: {
    fontSize: 12,
    lineHeight: 1.625,
    textWrap: 'pretty',
    color: tokens.mutedForeground,
  },
  cardTitle: {
    fontSize: 14,
    fontWeight: 500,
  },
  asideNote: {
    flexShrink: 0,
    fontSize: 12,
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  filed: {
    display: 'flex',
    flexDirection: 'column',
    gap: 6,
  },
  filedTerm: {
    minWidth: 0,
    overflowWrap: 'anywhere',
    textWrap: 'pretty',
    color: tokens.mutedForeground,
  },
  filedFiles: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    gap: 4,
  },
})

/** one thing that happened, whatever kind of thing it was */
interface Node {
  readonly key: string
  readonly at: string
  /** its place in the served ascending order, for same-instant ordering */
  readonly seq: number
  readonly kind: 'version' | 'act' | 'ask' | 'answer' | 'transition' | 'recognition'
  /** how loudly the thread marks it: a decision against you, or the newest word */
  readonly weight: 'plain' | 'strong' | 'alert'
  readonly render: () => ReactNode
}

/** a round's worth of nodes, or one thing that belongs to no round */
type TrailItem =
  | {
      readonly kind: 'round'
      readonly key: string
      readonly at: string
      readonly round: Round
      readonly nodes: readonly Node[]
    }
  | { readonly kind: 'loose'; readonly key: string; readonly at: string; readonly node: Node }

export function EntryHistory({
  open,
  entryId,
  itemTitle,
  subject,
  onClose,
}: {
  /** false while it animates shut; it keeps drawing what it was showing */
  open: boolean
  entryId: string
  /** the question this claim answers, for the panel's second line */
  itemTitle?: string | undefined
  /**
   * Whose claim this is, when the reader is not that person.
   *
   * The account is one account and it is told the same way to everybody,
   * but not in the same voice: "I submitted version 2" is the right sentence
   * for the person who submitted it and the wrong one for the reviewer
   * reading over their shoulder. Absent, the reader is the subject.
   */
  subject?: string | undefined
  onClose: () => void
}) {
  const query = useApiQuery(assessmentApi)

  const history = useQuery(query.assessment.getEntryHistory.queryOptions({ params: { entryId } }))
  const failure = useHistoryFailure(history.error)
  const data = history.data
  const asks =
    data === undefined
      ? 0
      : data.rounds.reduce((count, round) => count + round.supplements.length, 0)

  return (
    <SidePanel
      open={open}
      title={m.entry_historyTitle()}
      description={
        data === undefined
          ? undefined
          : m.entry_trailSubtitle({
              item: itemTitle ?? '',
              versions: data.revisions.length,
              rounds: data.rounds.length,
              asks,
            })
      }
      onClose={onClose}
    >
      <AsyncSection
        pending={history.isPending}
        error={failure}
        retrying={history.isFetching}
        loadingLabel={commonMessages.state_loading()}
        retryLabel={commonMessages.action_retry()}
        onRetry={() => void history.refetch()}
        skeleton={<Skeleton className={stylex.props(styles.skeleton).className} />}
      >
        {data !== undefined && (
          <AttachmentScope files={data.files} context={EntryFiles.at({ entryId })}>
            <Trail data={data} subject={subject} />
          </AttachmentScope>
        )}
      </AsyncSection>
    </SidePanel>
  )
}

/**
 * Why a claim's account could not be read, worded for the reader: a claim
 * that is not there (or no longer theirs to read) is said to be missing,
 * with nothing to try again; anything else is a reading that may go through
 * on another try. Both hosts put it inside a panel of their own.
 */
function useHistoryFailure(error: unknown) {
  const failures = useLoadFailure()
  return error === null || error === undefined
    ? null
    : failures.of(error, {
        missing: [ENTRY_MISSING],
        copy: { missing: { title: m.entrySheet_missingTitle() } },
      })
}

/** the code a claim's account answers with where the claim is not there */
const ENTRY_MISSING = 'ASSESSMENT_ENTRY_NOT_FOUND'

/**
 * The account alone, for a host that brings its own shell: the detail
 * drawer shows it as one tab beside the filed content, and a second panel
 * around it there would be a drawer inside a drawer.
 */
export function EntryTrail({
  entryId,
  subject,
}: {
  entryId: string
  subject?: string | undefined
}) {
  const query = useApiQuery(assessmentApi)

  const history = useQuery(query.assessment.getEntryHistory.queryOptions({ params: { entryId } }))
  const failure = useHistoryFailure(history.error)
  return (
    <AsyncSection
      pending={history.isPending}
      error={failure}
      retrying={history.isFetching}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={() => void history.refetch()}
      skeleton={<Skeleton className={stylex.props(styles.skeleton).className} />}
    >
      {history.data !== undefined && (
        <AttachmentScope files={history.data.files} context={EntryFiles.at({ entryId })}>
          <Trail data={history.data} subject={subject} />
        </AttachmentScope>
      )}
    </AsyncSection>
  )
}

type History = ApiResult<typeof assessmentApi, 'assessment', 'getEntryHistory'>
type Round = History['rounds'][number]
type Revision = History['revisions'][number]
type Supplement = Round['supplements'][number]

function Trail({ data, subject }: { data: History; subject: string | undefined }) {
  const items = useTrail(data, subject)
  if (items.length === 0) {
    return <p {...stylex.props(styles.empty)}>{m.entry_trailEmpty()}</p>
  }
  return (
    <div {...stylex.props(styles.trail)}>
      {items.map((item) =>
        item.kind === 'round' ? (
          <section
            key={item.key}
            data-testid="trail-round"
            data-round-no={item.round.roundNo}
            data-standing={item.round.state === 'completed' ? 'ended' : 'ongoing'}
            {...stylex.props(styles.roundSection)}
          >
            <div {...stylex.props(styles.headRow)}>
              <h4 {...stylex.props(styles.roundTitle)}>
                {m.entry_trailRound({ no: item.round.roundNo })}
              </h4>
              {item.round.effect != null ? (
                // what an appeal or a re-examination did to the result, as
                // the system tells it by comparing before and after
                <Badge variant="secondary" data-effect={item.round.effect}>
                  {roundEffectMessage(item.round.effect)()}
                </Badge>
              ) : item.round.state === 'completed' ? (
                <Badge variant="secondary">{m.entry_roundEnded()}</Badge>
              ) : (
                <Badge variant="outline" className={stylex.props(styles.ongoingBadge).className}>
                  {m.entry_roundOngoing()}
                </Badge>
              )}
            </div>
            <Thread nodes={item.nodes} />
          </section>
        ) : (
          <Thread key={item.key} nodes={[item.node]} />
        ),
      )}
    </div>
  )
}

/** one border, and every node hangs a dot on it */
function Thread({ nodes }: { nodes: readonly Node[] }) {
  return (
    <div {...stylex.props(styles.thread)}>
      {nodes.map((node) => (
        <div
          key={node.key}
          // what kind of thing happened, said as a fact: a test about the
          // account's shape asks for the nodes, not for their sentences
          data-testid="trail-node"
          data-kind={node.kind}
          {...stylex.props(styles.node)}
        >
          <span
            aria-hidden
            {...stylex.props(
              styles.dot,
              node.weight === 'alert'
                ? styles.dotAlert
                : node.weight === 'strong'
                  ? styles.dotStrong
                  : styles.dotPlain,
            )}
          />
          {node.render()}
        </div>
      ))}
    </div>
  )
}

/** newest first; the served order breaks the ties one transaction leaves */
const newestFirst = (a: { at: string; seq: number }, b: { at: string; seq: number }) =>
  Date.parse(b.at) - Date.parse(a.at) || b.seq - a.seq

/**
 * The account as sections: one per round, newest round first, each round's
 * own moments newest first inside it - plus, between them, whatever belongs
 * to no round (a version drafted and never submitted, an administrator's
 * hand on the claim itself).
 */
function useTrail(data: History, subject: string | undefined): readonly TrailItem[] {
  // the round a version opened, for seating the version inside it
  const roundOfRevision = new Map<string, Round>()
  for (const round of data.rounds) {
    if (!roundOfRevision.has(round.revisionId)) roundOfRevision.set(round.revisionId, round)
  }
  const byId = new Map(data.rounds.map((round) => [round.id, round]))
  const successorOf = new Map<string, Round>()
  for (const round of data.rounds) {
    if (round.supersedesInstanceId !== null) {
      const before = byId.get(round.supersedesInstanceId)
      if (before !== undefined) successorOf.set(before.id, round)
    }
  }
  /** the administrator's stated reason for a re-route, off the old round's own event */
  const rerouteReasonOf = (round: Round): string | null => {
    const before =
      round.supersedesInstanceId === null ? undefined : byId.get(round.supersedesInstanceId)
    const said = [...(before?.events ?? [])].reverse().find((event) => event.kind === 'rerouted')
    return said?.comment ?? null
  }

  // A determination is told where it was made: under the word that made it.
  // One round's final approval, the office's record, an administrator's
  // re-determination - each already has its own line here, and a second
  // line beside it saying "determination" read as a second thing happening.
  const recognitions = data.recognitions ?? []
  const placed = new Set<string>()
  const ofEvent = new Map<string, Recognition>()
  for (const one of recognitions) {
    if (one.reviewEventId !== null) ofEvent.set(one.reviewEventId, one)
  }
  // The claim's own log repeats, for the activity feed, some acts a round's
  // closing event already tells. One act is one line: the round's line
  // stands, and where the log knows the act more exactly (given up, not
  // merely taken back) the round's line takes that word.
  const twinned = new Set<number>()
  const retold = new Map<Round['events'][number], string>()
  for (const [index, event] of data.events.entries()) {
    const twin = ROUND_TWIN[event.kind]
    if (twin === undefined) continue
    for (const round of data.rounds) {
      const match = round.events.find(
        (one) => one.kind === twin.kind && sameMoment(one.at, event.at) && !retold.has(one),
      )
      if (match === undefined) continue
      twinned.add(index)
      retold.set(match, twin.retell ? event.kind : match.kind)
      break
    }
  }
  // what the office or a rule determined of one version, with no round and
  // no line of its own: it reads under the version it judged
  const ofVersion = new Map<string, Recognition[]>()
  const looseEventOf = new Map<number, Recognition>()
  for (const one of recognitions) {
    if (one.reviewInstanceId !== null && byId.has(one.reviewInstanceId)) continue
    const kinds = DETERMINING_ACTS[one.source]
    const index =
      kinds === undefined
        ? -1
        : data.events.findIndex(
            (event, at) =>
              !looseEventOf.has(at) &&
              kinds.includes(event.kind) &&
              sameMoment(event.at, one.createdAt),
          )
    if (index !== -1) {
      looseEventOf.set(index, one)
      placed.add(one.id)
    } else if (one.source === 'record' || one.source === 'import' || one.source === 'system') {
      const held = ofVersion.get(one.entryRevisionId)
      if (held === undefined) ofVersion.set(one.entryRevisionId, [one])
      else held.push(one)
    }
  }
  const versionDeterminations = (revisionId: string): readonly Recognition[] => {
    const held = ofVersion.get(revisionId) ?? []
    for (const one of held) placed.add(one.id)
    return held
  }

  const items: TrailItem[] = []
  let seq = 0

  for (const round of data.rounds) {
    const nodes: Node[] = []
    // A legacy re-routed round carried a copy of the administrator's event;
    // the section opener below says the same thing once. The supplement
    // exchange is likewise told once, by its structured ask-and-answer
    // cards - the raw events behind them would say every step twice.
    const events = round.events.filter(
      (event) =>
        event.kind !== 'supplement-requested' &&
        event.kind !== 'supplement-submitted' &&
        event.kind !== 'supplement-cancelled' &&
        !(round.origin === 'reroute' && event.kind === 'rerouted'),
    )
    const opener = roundOfRevision.get(round.revisionId)?.id === round.id ? 'version' : 'event'
    const ended = round.state === 'completed'
    // which version this round judges, for the acts that should name it
    const judgedNo = data.revisions.find((one) => one.id === round.revisionId)?.revisionNo ?? null

    if (round.origin === 'reroute') {
      // the section's own opener: one act of the administrator's, told as
      // where this round came from rather than as a second copy of it
      nodes.push({
        key: `t:${round.id}`,
        at: round.submittedAt,
        seq: seq++,
        kind: 'transition',
        weight: 'plain',
        render: () => (
          <RerouteStart
            no={round.roundNo}
            from={
              round.supersedesInstanceId === null
                ? null
                : (byId.get(round.supersedesInstanceId)?.roundNo ?? null)
            }
            reason={rerouteReasonOf(round)}
            at={round.submittedAt}
          />
        ),
      })
    }

    // a determination of this round whose own word is not on the page (an
    // older round, a fixture) still belongs to the round's approval
    const unspoken = recognitions.filter(
      (one) =>
        one.reviewInstanceId === round.id &&
        (one.reviewEventId === null || !events.some((event) => event.id === one.reviewEventId)),
    )
    const lastApproval = events.findLastIndex((event) => event.kind === 'approved')
    const judged = data.revisions.find((one) => one.id === round.revisionId)

    for (const [index, event] of events.entries()) {
      const kind = retold.get(event) ?? event.kind
      const decisive = kind === 'rejected' || kind === 'revision-required'
      const opensRound = round.origin !== 'reroute' && opener === 'event' && index === 0
      const endsRound = ended && index === events.length - 1
      const determined =
        ofEvent.get(event.id) ?? (index === lastApproval ? (unspoken.shift() ?? null) : null)
      if (determined !== null) placed.add(determined.id)
      nodes.push({
        key: `e:${round.id}:${index}`,
        at: event.at,
        seq: seq++,
        kind: 'act',
        weight: decisive ? 'alert' : kind === 'approved' ? 'strong' : 'plain',
        render: () => (
          <Act
            event={kind === event.kind ? event : { ...event, kind }}
            subject={subject}
            roundNo={round.roundNo}
            revisionNo={judgedNo}
            marker={endsRound ? 'ended' : opensRound ? 'started' : undefined}
            continuedBy={
              endsRound && event.kind === 'rerouted'
                ? (successorOf.get(round.id)?.roundNo ?? null)
                : null
            }
            determined={determined}
            formConfig={judged?.formConfig}
          />
        ),
      })
    }

    for (const supplement of round.supplements) {
      nodes.push({
        key: `a:${supplement.id}`,
        at: supplement.requestedAt,
        seq: seq++,
        kind: 'ask',
        weight: supplement.status === 'open' ? 'alert' : 'plain',
        render: () => <Ask supplement={supplement} subject={subject} endedBy={round.outcome} />,
      })
      if (supplement.response !== null) {
        const revision = data.revisions.find((one) => one.id === round.revisionId)
        nodes.push({
          key: `r:${supplement.id}`,
          at: supplement.response.respondedAt,
          seq: seq++,
          kind: 'answer',
          weight: 'strong',
          render: () => (
            <Answer
              supplement={supplement}
              revisionNo={revision?.revisionNo ?? null}
              subject={subject}
            />
          ),
        })
      }
    }

    // the version that opened this round sits at its foot: what was filed
    // is how the round began
    if (opener === 'version') {
      const revision = data.revisions.find((one) => one.id === round.revisionId)
      if (revision !== undefined) {
        const determinations = versionDeterminations(revision.id)
        nodes.push({
          key: `v:${revision.id}`,
          at: revision.createdAt,
          seq: -1,
          kind: 'version',
          weight: 'plain',
          render: () => (
            <Version
              revision={revision}
              subject={subject}
              marker="started"
              markerNo={round.roundNo}
              determinations={determinations}
            />
          ),
        })
      }
    }

    // only what found no line to stand under keeps a line of its own
    for (const recognition of recognitions) {
      if (recognition.reviewInstanceId !== round.id || placed.has(recognition.id)) continue
      placed.add(recognition.id)
      nodes.push(recognitionNode(recognition, seq++))
    }

    nodes.sort(newestFirst)
    items.push({
      kind: 'round',
      key: `round:${round.id}`,
      at: nodes[0]?.at ?? round.submittedAt,
      round,
      nodes,
    })
  }

  // versions no round ever judged: drafts still on the desk, edits between
  for (const revision of data.revisions) {
    if (roundOfRevision.has(revision.id)) continue
    const determinations = versionDeterminations(revision.id)
    items.push({
      kind: 'loose',
      key: `v:${revision.id}`,
      at: revision.createdAt,
      node: {
        key: `v:${revision.id}`,
        at: revision.createdAt,
        seq: seq++,
        kind: 'version',
        weight: 'plain',
        render: () => (
          <Version revision={revision} subject={subject} determinations={determinations} />
        ),
      },
    })
  }

  // what happened to the claim that no round explains - being sent back
  // because the question changed, most of all
  for (const [index, event] of data.events.entries()) {
    if (twinned.has(index)) continue
    const determined = looseEventOf.get(index) ?? null
    items.push({
      kind: 'loose',
      key: `o:${index}`,
      at: event.at,
      node: {
        key: `o:${index}`,
        at: event.at,
        seq: seq++,
        kind: 'act',
        weight: determined !== null ? 'strong' : 'plain',
        render: () => (
          <>
            <Line title={actTitle(event, subject)} at={event.at} />
            {event.reason !== null && (
              <Quoted label={m.entry_trailReasonLabel()}>{event.reason}</Quoted>
            )}
            {determined !== null && <Determined recognition={determined} />}
          </>
        ),
      },
    })
  }

  for (const recognition of recognitions) {
    if (placed.has(recognition.id)) continue
    placed.add(recognition.id)
    const node = recognitionNode(recognition, seq++)
    items.push({ kind: 'loose', key: node.key, at: node.at, node })
  }

  // Sections and loose pieces share one clock, newest first. A re-route
  // ends one round and opens the next in the same instant, so the tie goes
  // to the higher round: the section that says where the work went sits
  // under the one that says where it now is.
  return items.sort(
    (a, b) =>
      Date.parse(b.at) - Date.parse(a.at) ||
      (b.kind === 'round' ? b.round.roundNo : -1) - (a.kind === 'round' ? a.round.roundNo : -1),
  )
}

/**
 * The acts on a claim's own log that a round's closing event already tells,
 * by the event that tells them. `retell` where the log's word is the more
 * exact of the two and the round's line should say it.
 */
const ROUND_TWIN: Record<string, { readonly kind: string; readonly retell: boolean }> = {
  'withdrawn-by-submitter': { kind: 'cancelled-by-submitter', retell: false },
  'abandoned-by-submitter': { kind: 'cancelled-by-submitter', retell: true },
  'revision-required': { kind: 'returned-for-revision', retell: false },
  'voided-by-staff': { kind: 'cancelled-by-staff', retell: false },
}

/** the acts outside any round that make a determination, by where it came from */
const DETERMINING_ACTS: Record<string, readonly string[]> = {
  redetermination: ['recognition-corrected', 'rejection-overturned'],
  system: ['auto-approved'],
}

/** written in one transaction: the clock may differ by a tick, never by a beat */
const sameMoment = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) <= 1500

type Recognition = NonNullable<History['recognitions']>[number]

/** a determination nothing on the page explains, on a line of its own */
function recognitionNode(recognition: Recognition, seq: number): Node {
  return {
    key: `recognition:${recognition.id}`,
    at: recognition.createdAt,
    seq,
    kind: 'recognition',
    weight: 'strong',
    render: () => (
      <>
        <Line
          title={m.recognition_history()}
          at={recognition.createdAt}
          aside={<Badge variant="outline">{sourceLabelOf(recognition.source)()}</Badge>}
        />
        {recognition.actorName !== null && (
          <p {...stylex.props(styles.quietNote)}>{recognition.actorName}</p>
        )}
        <Determined recognition={recognition} bare />
      </>
    ),
  }
}

/**
 * What an act determined the claim as, under the act: the values in the
 * words of the question version that judged them.
 */
function Determined({ recognition, bare = false }: { recognition: Recognition; bare?: boolean }) {
  const locale = useLocale()
  // a question with nothing to determine has nothing to list, and a card
  // saying so under every approval would be noise
  if (recognitionRows(recognition, locale).length === 0) return null
  return (
    <div
      {...stylex.props(styles.card)}
      data-testid="history-recognition"
      data-recognition-id={recognition.id}
    >
      {!bare && <p {...stylex.props(styles.cardTitle)}>{m.recognition_history()}</p>}
      <RecognitionValues snapshot={recognition} />
    </div>
  )
}

/** the head of a node: what it is, and when - always in that order */
function Line({
  title,
  aside,
  at,
  tone,
}: {
  title: string
  aside?: ReactNode
  at: string
  tone?: 'alert'
}) {
  const locale = useLocale()
  const zone = useBatchZone()
  return (
    <div {...stylex.props(styles.headRow)}>
      <p {...stylex.props(styles.lineTitle, tone === 'alert' && styles.lineAlert)}>{title}</p>
      {aside}
      <span {...stylex.props(styles.spacer)} />
      <p {...stylex.props(styles.lineWhen)}>{timeOf(at, locale, zone)}</p>
    </div>
  )
}

/**
 * The round's own lifecycle, said in so many words rather than inferred -
 * and by number, because "this round" under an ended section reads as the
 * one currently running.
 */
function LifecycleMark({ marker, no }: { marker: 'started' | 'ended'; no: number }) {
  return (
    <p data-testid="round-mark" data-mark={marker} {...stylex.props(styles.mark)}>
      {(marker === 'started' ? m.entry_roundStartedMark : m.entry_roundEndedMark)({ no })}
    </p>
  )
}

/** somebody's own words, quoted rather than restated */
function Quoted({
  children,
  tone,
  label,
}: {
  children: ReactNode
  tone?: 'alert'
  /** what kind of words these are, where the line above does not say */
  label?: string
}) {
  return (
    <div {...stylex.props(styles.quoted, tone === 'alert' && styles.quotedAlert)}>
      {label !== undefined && <p {...stylex.props(styles.quietNote)}>{label}</p>}
      <p>{children}</p>
    </div>
  )
}

/** how a re-routed round begins: where it came from, and on whose word */
function RerouteStart({
  no,
  from,
  reason,
  at,
}: {
  no: number
  from: number | null
  reason: string | null
  at: string
}) {
  return (
    <div {...stylex.props(styles.stack)}>
      <Line title={m.entry_roundReroutedStart()} at={at} />
      <LifecycleMark marker="started" no={no} />
      {from !== null && (
        <p {...stylex.props(styles.quietNote)}>{m.entry_roundReroutedFrom({ no: from })}</p>
      )}
      {reason !== null && reason !== '' && (
        <Quoted label={m.entry_trailReasonLabel()}>{reason}</Quoted>
      )}
    </div>
  )
}

function Version({
  revision,
  subject,
  marker,
  markerNo,
  determinations = [],
}: {
  revision: Revision
  subject: string | undefined
  marker?: 'started'
  markerNo?: number
  /** what this version was determined as without a round to say it in */
  determinations?: readonly Recognition[]
}) {
  return (
    <>
      <Line
        title={
          // what this version IS, said by where it came from. A settled
          // administrative fact was not filed by the person it is about, and
          // telling them they wrote it is telling them something untrue.
          revision.source === 'record' || revision.source === 'import'
            ? subject === undefined
              ? (revision.source === 'import' ? m.entry_trailImported : m.entry_trailRecorded)()
              : (revision.source === 'import' ? m.entry_trailImportedBy : m.entry_trailRecordedBy)({
                  who: subject,
                })
            : subject === undefined
              ? (revision.revisionNo === 1 ? m.entry_trailVersionFirst : m.entry_trailVersion)({
                  no: revision.revisionNo,
                })
              : (revision.revisionNo === 1 ? m.entry_trailVersionFirstBy : m.entry_trailVersionBy)({
                  who: subject,
                  no: revision.revisionNo,
                })
        }
        at={revision.createdAt}
      />
      {marker !== undefined && markerNo !== undefined && (
        <LifecycleMark marker={marker} no={markerNo} />
      )}
      <FiledFields
        payload={revision.payload}
        formConfig={revision.formConfig}
        attachments={revision.attachments}
        note={
          revision.note === null
            ? null
            : {
                // a record's words are what it stands on; a filer's are their note
                label: (revision.source === 'record' || revision.source === 'import'
                  ? m.entry_recordBasis
                  : m.entry_note)(),
                text: revision.note,
              }
        }
      />
      {determinations.map((one) => (
        <Determined key={one.id} recognition={one} />
      ))}
    </>
  )
}

/**
 * One event's headline in the right voice: the reader's own acts speak to
 * them where the reader is the filer, and carry the actor's name for
 * everybody else.
 */
const actTitle = (
  event: { kind: string; actorName?: string | null; byRound?: boolean },
  subject: string | undefined,
): string => {
  const own = subject === undefined ? ownReviewEventMessage(event.kind) : undefined
  if (own !== undefined) return own()
  const said = reviewEventMessage(event.kind, event.actorName != null, event.byRound === true)
  return said.message(
    said.needsActor
      ? {
          who: event.actorName ?? (event.byRound === true ? m.event_somebody : m.event_reviewer)(),
        }
      : {},
  )
}

function Act({
  event,
  subject,
  roundNo,
  revisionNo,
  marker,
  continuedBy,
  determined = null,
  formConfig,
}: {
  event: Round['events'][number]
  subject: string | undefined
  roundNo: number
  /** the version the round judges, so a submission can name what it carried */
  revisionNo?: number | null
  /** whether this act is the round's own beginning or end */
  marker?: 'started' | 'ended' | undefined
  /** the round that carries on from here, when a re-route ended this one */
  continuedBy?: number | null
  /** what this act determined the claim as, when it determined anything */
  determined?: Recognition | null
  /** the form the judged version was written under, for reading advice back */
  formConfig?: unknown
}) {
  // "submitted" alone does not say WHAT went in; where the version is
  // known, the sentence carries it
  const title =
    event.kind === 'submitted' && revisionNo != null
      ? subject === undefined
        ? m.entry_trailSubmitted({ no: revisionNo })
        : m.entry_trailSubmittedBy({ who: subject, no: revisionNo })
      : actTitle(event, subject)
  return (
    <>
      <Line title={title} at={event.at} />
      {marker !== undefined && <LifecycleMark marker={marker} no={roundNo} />}
      {continuedBy != null && (
        <p {...stylex.props(styles.quietNote)}>{m.entry_roundReroutedNext({ no: continuedBy })}</p>
      )}
      {event.reason !== null && (
        <div {...stylex.props(styles.reasonRow)}>
          <Badge variant="secondary" className={stylex.props(styles.plainBadge).className}>
            {m.entry_trailReason({ value: event.reason })}
          </Badge>
        </div>
      )}
      {event.comment !== null && event.comment !== '' && (
        // Whose words these are depends on the act. A reviewer deciding
        // writes a review opinion; somebody contesting a decision writes
        // why they contest it, and calling that "审核意见" put the filer's
        // own sentence under the reviewer's name for it.
        <Quoted label={commentLabelOf(event.kind)()}>{event.comment}</Quoted>
      )}
      {/* advice given with the decision is part of the decision's line: it
          is not a second thing that happened, and it says it is advice */}
      {event.suggestedPayload != null && (
        <Suggestion payload={event.suggestedPayload} formConfig={formConfig} subject={subject} />
      )}
      {determined !== null && <Determined recognition={determined} />}
    </>
  )
}

/** what to call the words one act carries */
const commentLabelOf = (kind: string) =>
  kind === 'appealed'
    ? m.entry_appealReason
    : kind === 'reopened'
      ? m.staff_reopenReason
      : kind === 'superseded-by-redetermination'
        ? m.staff_redetermineReason
        : kind === 'escalated'
          ? m.review_escalateReason
          : kind === 'rerouted' || kind === 'cancelled-item-voided'
            ? m.entry_trailReasonLabel
            : m.review_comment

/** what a round that revisited a result did to it, in words */
const roundEffectMessage = (effect: 'upheld' | 'corrected' | 'revoked' | 'overturned') =>
  effect === 'upheld'
    ? m.entry_effectUpheld
    : effect === 'corrected'
      ? m.entry_effectCorrected
      : effect === 'revoked'
        ? m.entry_effectRevoked
        : m.entry_effectOverturned

function Ask({
  supplement,
  subject,
  endedBy,
}: {
  supplement: Supplement
  subject: string | undefined
  /** how the round that asked ended, which is why an unanswered ask closed */
  endedBy: string | null
}) {
  const standing: Message =
    supplement.status === 'answered'
      ? m.supplement_statusAnswered
      : supplement.status === 'cancelled'
        ? m.entry_trailAskCancelled
        : supplement.status === 'superseded'
          ? endedBy === 'subject-excluded'
            ? m.outcome_subjectExcluded
            : m.entry_trailAskSuperseded
          : m.entry_trailAskWaiting
  return (
    <>
      <Line
        title={(subject === undefined ? m.entry_supplementTitle : m.entry_trailAskOut)()}
        tone="alert"
        aside={
          <Badge variant="secondary" className={stylex.props(styles.standingBadge).className}>
            {standing()}
          </Badge>
        }
        at={supplement.requestedAt}
      />
      {supplement.requestedByName !== null && (
        <p {...stylex.props(styles.quietNote)}>{supplement.requestedByName}</p>
      )}
      <Quoted tone="alert" label={m.entrySheet_supAsk()}>
        {supplement.instructions}
      </Quoted>
      <div {...stylex.props(styles.chipRow)}>
        {supplement.requirements.map((asked) => (
          <span key={asked.key} {...stylex.props(styles.chip)}>
            {asked.label}
            <span {...stylex.props(styles.chipKind)}>
              {(asked.kind === 'file' ? m.supplement_addFile : m.supplement_addText)()}
            </span>
          </span>
        ))}
      </div>
    </>
  )
}

function Answer({
  supplement,
  revisionNo,
  subject,
}: {
  supplement: Supplement
  revisionNo: number | null
  subject: string | undefined
}) {
  const response = supplement.response
  if (response === null) return null
  const answers = (response.payload ?? {}) as Record<string, unknown>
  return (
    <>
      <Line
        title={
          subject === undefined
            ? m.entry_trailAnswered()
            : m.entry_trailAnsweredBy({ who: subject })
        }
        at={response.respondedAt}
      />
      <div {...stylex.props(styles.card)}>
        <dl {...stylex.props(styles.grid)}>
          {supplement.requirements
            .filter((asked) => asked.kind === 'text')
            .map((asked) => (
              <div key={asked.key} {...stylex.props(styles.gridRow)}>
                <dt {...stylex.props(styles.term)}>{asked.label}</dt>
                <dd {...stylex.props(styles.detail)}>
                  {typeof answerOf(answers, asked.key) === 'string'
                    ? (answerOf(answers, asked.key) as string)
                    : '–'}
                </dd>
              </div>
            ))}
        </dl>
        {response.attachments.map((attachment) => (
          <AttachmentLink
            key={attachment.attachmentId}
            attachmentId={attachment.attachmentId}
            variant="line"
          />
        ))}
        {/* the one thing about a supplement a reader cannot see for
            themselves: it did not overwrite what they had already filed */}
        {revisionNo !== null && (
          <p {...stylex.props(styles.softNote)}>
            {(subject === undefined ? m.entry_trailAnswerKept : m.entry_trailAnswerKeptOut)({
              no: revisionNo,
            })}
          </p>
        )}
      </div>
    </>
  )
}

function Suggestion({
  payload,
  formConfig,
  subject,
}: {
  payload: unknown
  formConfig?: unknown
  subject: string | undefined
}) {
  return (
    <div {...stylex.props(styles.card)} data-testid="trail-suggestion">
      <div {...stylex.props(styles.headRow)}>
        <p {...stylex.props(styles.cardTitle)}>{m.entry_suggestionTitle()}</p>
        <span {...stylex.props(styles.spacer)} />
        <p {...stylex.props(styles.asideNote)}>{m.entry_suggestionAdvisory()}</p>
      </div>
      <FiledFields payload={payload} formConfig={formConfig} />
      <p {...stylex.props(styles.softNote)}>
        {(subject === undefined ? m.entry_suggestionHint : m.entry_suggestionHintOut)()}
      </p>
    </div>
  )
}

/**
 * Business data as the person filed it, under the names they answered, in
 * the order the form asked - file fields included. Files used to be pulled
 * out and stacked at the bottom, which turned "certificate" and "photo of
 * the award" into one anonymous pile; each file field keeps its place and
 * its files sit under its own name. Values the form no longer names stand
 * under their raw handle, and files nothing cites any more close the list:
 * the account must never come up short.
 */
function FiledFields({
  payload,
  formConfig,
  attachments,
  note = null,
}: {
  payload: unknown
  formConfig?: unknown
  attachments?: readonly { readonly attachmentId: string }[]
  /** the words filed beside the fields, under the name they go by */
  note?: { readonly label: string; readonly text: string } | null
}) {
  if (typeof payload !== 'object' || payload === null) return null
  const record = payload as Record<string, unknown>
  const fields = fieldsOf(formConfig ?? null)
  const known = new Set(fields.map((field) => field.key))
  const filesOf = (value: unknown): readonly string[] =>
    Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string') : []
  const rows: {
    key: string
    label: string
    value: { kind: 'text'; text: string } | { kind: 'files'; ids: readonly string[] }
  }[] = []
  for (const field of fields) {
    const value = answerOf(record, field.key)
    if (field.type === 'attachment') {
      const ids = filesOf(value)
      if (ids.length > 0)
        rows.push({ key: field.key, label: field.label, value: { kind: 'files', ids } })
      continue
    }
    // a field somebody filled and then cleared is part of what they filed:
    // the row stands and says it is empty, rather than reading as a field
    // that was never there
    if (typeof value === 'string' || typeof value === 'number') {
      rows.push({
        key: field.key,
        label: field.label,
        // through the field's own words: a number prints, a choice reads as
        // the administrator's label rather than the stable value
        value: { kind: 'text', text: displayValueOf(field, value) },
      })
    }
  }
  for (const key of Object.keys(record)) {
    if (known.has(key)) continue
    const value = record[key]
    if (typeof value === 'string') {
      rows.push({ key, label: key, value: { kind: 'text', text: value } })
    }
  }
  // files this version carries that no field claims any more: still filed,
  // so still shown, at the end rather than nowhere
  const cited = new Set(rows.flatMap((row) => (row.value.kind === 'files' ? row.value.ids : [])))
  const orphaned = (attachments ?? []).map((one) => one.attachmentId).filter((id) => !cited.has(id))
  if (rows.length === 0 && orphaned.length === 0 && note === null) return null
  return (
    <div {...stylex.props(styles.filed)}>
      <dl {...stylex.props(styles.grid)}>
        {rows.map((row) => (
          <div key={row.key} {...stylex.props(styles.gridRow)}>
            <dt {...stylex.props(styles.filedTerm)}>{row.label}</dt>
            {row.value.kind === 'text' ? (
              <dd {...stylex.props(styles.detail, row.value.text === '' && styles.mutedInk)}>
                {row.value.text === '' ? m.entry_fieldCleared() : row.value.text}
              </dd>
            ) : (
              <dd {...stylex.props(styles.filedFiles)}>
                {row.value.ids.map((attachmentId) => (
                  <AttachmentLink key={attachmentId} attachmentId={attachmentId} variant="line" />
                ))}
              </dd>
            )}
          </div>
        ))}
        {note !== null && (
          <div data-testid="filed-note" {...stylex.props(styles.gridRow)}>
            <dt {...stylex.props(styles.filedTerm)}>{note.label}</dt>
            <dd {...stylex.props(styles.detail)}>{note.text}</dd>
          </div>
        )}
      </dl>
      {orphaned.map((attachmentId) => (
        <AttachmentLink key={attachmentId} attachmentId={attachmentId} variant="line" />
      ))}
    </div>
  )
}

/**
 * A record's clock: to the second, because records are compared and cited,
 * and with the year whenever it is not this one - "12/31" across a year
 * boundary reads as the wrong year with no warning. On the batch's clock.
 */
const timeOf = (iso: string, locale: SupportedLocale, zone: string | undefined): string => {
  const then = new Date(iso)
  return formatDateTime(
    then,
    locale,
    yearOf(then.getTime(), zone) === yearOf(Date.now(), zone)
      ? 'numeric-time'
      : 'numeric-year-time',
    zone,
  )
}
