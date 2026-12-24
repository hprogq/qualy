import * as stylex from '@stylexjs/stylex'
import { Badge } from '@qualy/ui/badge'
import * as m from '#messages'
import { sourceLabelOf } from '../source.ts'
import { Determined, Line, Quoted } from './Line.tsx'
import { Act, Answer, Ask, RerouteStart, Version } from './acts.tsx'
import type { History, Node, Recognition, Round, TrailItem } from './model.ts'
import { historyStyles } from './styles.ts'
import { actTitle } from './words.ts'

/** newest first; the served order breaks the ties one transaction leaves */
const newestFirst = (a: { at: string; seq: number }, b: { at: string; seq: number }) =>
  Date.parse(b.at) - Date.parse(a.at) || b.seq - a.seq

/**
 * The account as sections: one per round, newest round first, each round's
 * own moments newest first inside it - plus, between them, whatever belongs
 * to no round (a version drafted and never submitted, an administrator's
 * hand on the claim itself).
 */
export function useTrail(data: History, subject: string | undefined): readonly TrailItem[] {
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
    // The supplement exchange is told once, by its structured ask-and-answer
    // cards - the raw events behind them would say every step twice.
    const events = round.events.filter(
      (event) =>
        event.kind !== 'supplement-requested' &&
        event.kind !== 'supplement-submitted' &&
        event.kind !== 'supplement-cancelled',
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

    // a determination of this round whose own word is not on the page still
    // belongs to the round's approval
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
          <p {...stylex.props(historyStyles.quietNote)}>{recognition.actorName}</p>
        )}
        <Determined recognition={recognition} bare />
      </>
    ),
  }
}
