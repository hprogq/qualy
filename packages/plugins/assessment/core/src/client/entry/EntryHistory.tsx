import * as stylex from '@stylexjs/stylex'
import { AsyncSection, SidePanel } from '@qualy/ui/admin'
import { Badge } from '@qualy/ui/badge'
import { Skeleton } from '@qualy/ui/skeleton'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import * as m from '#messages'
import { EntryFiles } from '../../attachment/contexts.ts'
import { assessmentApi } from '../api.ts'
import { AttachmentScope } from './AttachmentScope.tsx'
import type { History, Node } from './history/model.ts'
import { historyStyles } from './history/styles.ts'
import { useTrail } from './history/use-trail.tsx'
import { roundEffectMessage } from './history/words.ts'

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
})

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
            <div {...stylex.props(historyStyles.headRow)}>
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
