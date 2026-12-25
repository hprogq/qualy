import * as stylex from '@stylexjs/stylex'
import type { ReactNode } from 'react'
import { AtWidth } from '@qualy/ui/at-width'
import { Button } from '@qualy/ui/button'
import { Drill, type DrillMove, Swap } from '@qualy/ui/reveal'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { a11yStyles } from '@qualy/ui/visually-hidden'
import {
  isRecordId,
  LoadFailure,
  useApiQuery,
  useLoadFailure,
  useScreenAsideOffered,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import * as m from '#messages'
import { assessmentApi } from '../api.ts'
import { WorkspaceSkeleton } from '../entry/workspace/WorkspaceSkeleton.tsx'
import { ParticipantAccountLayout } from './ParticipantAccountLayout.tsx'
import { ParticipantEntries } from './ParticipantEntries.tsx'
import { useParticipantEntries } from './participant-entries.ts'
import { AccountScore } from './person/AccountScore.tsx'
import { PersonColumn } from './person/PersonColumn.tsx'
import { PersonHead } from './person/PersonHead.tsx'
import type { Half, ParticipantDto } from './person/model.ts'
import { useAccountLine } from './person/use-account-line.ts'
import { usePersonFacts } from './person/use-person-facts.tsx'
import { useRosterStanding } from './person/use-roster-standing.tsx'

// One participant's whole account, in the page the list came from.
//
// Who they are stands beside the work rather than above it. Where the
// window is wide enough for a column beside the page, the rail of the
// round's sections gives its place up to this person - the page draws the
// column itself and the shell's stylesheet stands the rail down for it
// (`data-screen-aside`), so html a server drew is already laid out so: their name, where they stand in the
// organization and on this round's roster, the two halves of their account,
// the way to the people either side of them and the way back to the list -
// and under all that the list itself, so the next person to open is a press
// away. The work itself - the claims, or the account's arithmetic - then
// takes the rest of the window, edge to edge. Narrower, the same things
// stand in a head over the work, the list a press away from where this
// person stands on it, and on a phone the facts fold behind the name.
//
// Stepping to another person is the same page with other facts in it: the
// column stays - and with it the list's place and whatever had the focus -
// and only the work steps up or down the way the list went.
//
// Two halves, because there are two questions: what was filed and decided,
// read in the same workspace the person files in, and what the total came
// to. They are the same facts read two ways, so either hands off to the
// other - a score line leads to the filing that earned it.

const styles = stylex.create({
  // ---- the work ----
  // The claims fill whatever the window leaves them and scroll inside;
  // the account is read down the page, and grows as long as it is.
  body: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
  },
  bodyFilled: {
    minHeight: { default: 0, [breakpoints.phone]: null },
    flexGrow: 1,
    flexShrink: { default: 1, [breakpoints.phone]: 0 },
    flexBasis: { default: '0%', [breakpoints.phone]: 'auto' },
  },
  bodyGrown: { flexGrow: 1, flexShrink: 0, flexBasis: 'auto' },
  swapFilled: {
    display: { default: 'flex', [breakpoints.phone]: null },
    minHeight: { default: 0, [breakpoints.phone]: null },
    flexGrow: { default: 1, [breakpoints.phone]: null },
    flexShrink: { default: 1, [breakpoints.phone]: null },
    flexBasis: { default: '0%', [breakpoints.phone]: null },
    flexDirection: { default: 'column', [breakpoints.phone]: null },
  },
  // the state stands where the work would, a little in from the column
  absent: {
    display: 'flex',
    flexGrow: 1,
    flexDirection: 'column',
    paddingInline: { default: 28, [breakpoints.phone]: 16 },
    paddingTop: { default: 24, [breakpoints.phone]: 16 },
    paddingBottom: 32,
  },
})

/** the code that says the person this page is about is not there */
const PARTICIPANT_MISSING = 'ASSESSMENT_PARTICIPANT_NOT_FOUND'

/**
 * The room the work stands in. Beside the person's column, from a desk's
 * width, it scrolls by itself under a bar of its own drawing; anywhere else
 * it is part of the page the shell scrolls.
 */
export function ParticipantResultDetail({
  batchId,
  participantId,
  pending = false,
  manageable,
  writable,
  mayRecord,
  view: addressed,
  step,
  entryId,
  neighbors,
  roster,
  listed,
  onListMoved,
  onView,
  onEntry,
  onFollow,
  onItem,
  onBack,
}: {
  batchId: string
  participantId: string
  pending?: boolean
  /** whether this reader may take somebody off the round or put them back */
  manageable: boolean
  /** false once the round is archived: it is kept as it closed */
  writable: boolean
  /** whether this reader holds the power that records, and so withdraws, a determination */
  mayRecord: boolean
  view: Half
  /** which way the list went to reach this person; the work steps the same way */
  step: DrillMove
  /** which claim is open, if any; the drawer over either half */
  entryId: string
  /**
   * The way to the people either side, in the list this page was opened
   * from: in the column, where the list stands under it, or in the head,
   * where it opens the list.
   */
  neighbors?: (seat: 'column' | 'head') => ReactNode
  /** that list itself, under the facts in the column beside the work */
  roster?: ReactNode
  /** who this is as that list read them, said until they are read themselves */
  listed?: ParticipantDto | null
  /** somebody's claims moved under the live round: the list may say something else now */
  onListMoved?: () => void
  onView: (next: Half) => void
  onEntry: (entryId: string) => void
  /** open a claim, its question AND the half it lives on, in one move */
  onFollow: (entryId: string, itemId: string | null) => void
  /** every claim under one question, on the claims half */
  onItem: (itemId: string) => void
  onBack: () => void
}) {
  const query = useApiQuery(assessmentApi)
  const line = useAccountLine({ batchId, participantId, onListMoved })

  // Stepping to the next person, the list beside the account has already
  // read who they are: said at once, the facts do not blank and come back
  // under the reader's eyes, and the list under them does not jump with them.
  // An address that cannot name anybody names nobody, and is not asked about.
  const shaped = isRecordId(participantId)
  const who = useQuery({
    ...query.assessment.getParticipant.queryOptions({ params: { batchId, participantId } }),
    enabled: shaped,
    staleTime: 30_000,
    // whether the claims open is the reader's standing over the person
    // before, which on one list is nearly always the same answer
    placeholderData: (before) =>
      listed !== undefined && listed !== null && listed.id === participantId
        ? { participant: listed, claims: before?.claims ?? true }
        : undefined,
  })
  // Whether this reader opens the person's claims, or reads their account
  // alone (ruling of 2026-09-29): the claims half is offered only where they
  // open, and an address naming it lands on the account otherwise. Unknown
  // while the person is on their way.
  const claimsOpen = who.data?.claims
  const view = claimsOpen === false ? 'score' : addressed
  const result = useQuery({
    ...query.assessment.getParticipantResult.queryOptions({ params: { batchId, participantId } }),
    enabled: shaped,
    staleTime: 30_000,
  })
  const items = useQuery(query.assessment.listItems.queryOptions({ params: { batchId } }))
  const entries = useQuery({
    ...useParticipantEntries(batchId, participantId),
    enabled: shaped && claimsOpen === true,
  })
  // The person this page is about is not there, or not this reader's to see,
  // or could not be read at all: said once, in the room their work would
  // have had, with the way back to the list. The column keeps the list
  // itself, so the next person is still a press away.
  const failures = useLoadFailure()
  const absentWords = {
    missing: {
      title: m.participantResults_missingTitle(),
      description: m.participantResults_missingHint(),
    },
    denied: {
      title: m.participantResults_deniedTitle(),
      description: m.participantResults_deniedHint(),
    },
  }
  const absent = shaped
    ? failures.subject(who, { missing: [PARTICIPANT_MISSING], copy: absentWords })
    : failures.missing({ copy: absentWords })

  const participant = who.data?.participant
  const claims = entries.data?.entries ?? []
  const excluded = participant?.status === 'excluded'
  const facts = usePersonFacts(batchId, participant)
  const standing = useRosterStanding({
    batchId,
    participantId,
    participant,
    offered: manageable && writable,
  })
  const shown = {
    facts,
    absent: absent?.kind,
    standingKey: standing.key,
    neighbors,
    // the two halves: what was filed and decided first, since that is what
    // somebody checking an account opens it for, and the total follows from it
    halves: [
      ...(claimsOpen === false
        ? []
        : [
            {
              key: 'entries' as const,
              label: m.participantResults_entriesTab,
              // How many claims there are is said once they are read: counted
              // from nothing while they are on their way, the half said
              // nobody had filed.
              count: entries.data === undefined ? null : claims.length,
              total: null,
            },
          ]),
      {
        key: 'score' as const,
        label: m.participantResults_scoreTab,
        count: null,
        total: result.data?.total ?? null,
      },
    ],
    view,
    onView,
    onBack,
  }

  // the claims fill the room and scroll inside it, except on a phone, where
  // they are part of the page, as long as they are
  const filled = view === 'entries'
  // a shell with a column for the screen to take - a workspace's, from a
  // desk's width up - gets the person standing in it
  const column = useScreenAsideOffered()
  const head = <PersonHead {...shown} participantId={participantId} />
  return (
    <ParticipantAccountLayout
      aside={column ? <PersonColumn {...shown} roster={roster} /> : undefined}
      label={participant?.displayName}
      pending={pending}
    >
      {column ? <AtWidth below={1024}>{head}</AtWidth> : head}
      {/* Beside the column the name stands in the column, which is a
            landmark of its own; the work still says whose it is, for a reader
            moving by headings through the main part of the page. */}
      {column && participant !== undefined && absent === null && (
        <AtWidth from={1024}>
          <h2 {...stylex.props(a11yStyles.visuallyHidden)}>
            {m.participantResults_accountHeading({
              name: participant.displayName,
              half: (view === 'score'
                ? m.participantResults_scoreTab
                : m.participantResults_entriesTab)(),
            })}
          </h2>
        </AtWidth>
      )}
      {/* another person's work arrives from the way the list went; the
          two halves of one person's replace each other in place */}
      <Drill
        move={step}
        drillKey={participantId}
        className={
          stylex.props(
            styles.body,
            filled && absent === null ? styles.bodyFilled : styles.bodyGrown,
          ).className
        }
      >
        {absent !== null ? (
          <div data-testid="participant-absent" {...stylex.props(styles.absent)}>
            <LoadFailure
              failure={absent}
              size="section"
              // the rest of the account failed with the person, and comes back with them
              // the claims come back with the person, where they open
              onRetry={() => {
                void who.refetch()
                void result.refetch()
              }}
              retrying={who.isFetching}
              extra={
                <Button variant={absent.retryable ? 'outline' : 'default'} onClick={onBack}>
                  {m.participantResults_back()}
                </Button>
              }
            />
          </div>
        ) : (
          <Swap swapKey={view} className={stylex.props(filled && styles.swapFilled).className}>
            {view === 'entries' && (claimsOpen !== true || participant === undefined) ? (
              // whether the claims open is said with the person: until then
              // the claims are not asked for, since a reader who reads the
              // account alone would only be refused them
              <WorkspaceSkeleton viewer="staff" open={false} />
            ) : view === 'entries' ? (
              <ParticipantEntries
                batchId={batchId}
                participantId={participantId}
                person={participant!}
                entryId={entryId}
                may={{
                  returnForRevision: writable && manageable,
                  withdraw: writable && mayRecord,
                  record: writable && mayRecord,
                }}
                line={line}
                closed={!writable || excluded}
                onEntry={onEntry}
              />
            ) : (
              <AccountScore
                result={result}
                items={items}
                entries={entries}
                claimsOpen={claimsOpen}
                waiting={who.isPending}
                closed={!writable ? 'archived' : excluded ? 'excluded' : null}
                line={line}
                onFollow={onFollow}
                onItem={onItem}
              />
            )}
          </Swap>
        )}
      </Drill>
      {standing.dialog}
    </ParticipantAccountLayout>
  )
}
