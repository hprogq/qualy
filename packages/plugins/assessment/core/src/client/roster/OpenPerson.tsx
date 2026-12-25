import { type ReactNode, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useLocation } from 'react-router'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useLoadFailure, usePageNavigate } from '@qualy/web-runtime'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { type RingShare, ShareRing } from '@qualy/ui/ring'
import { Skeleton } from '@qualy/ui/skeleton'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '../batch/when.ts'
import { DetailFace, DetailFrame, type SheetFact } from '../claims/sheet/DetailSheet.tsx'
import { points } from '../claims/words.ts'
import { OpenClaim } from '../round-claims/OpenClaim.tsx'
import type { Statement } from '../score/statement.ts'
import { StatementTable } from '../score/StatementTable.tsx'
import { unitLines } from '../table/unit-lines.ts'
import { useWalk } from '../table/use-walk.ts'
import type { DeedOn, RosterDeed } from './deeds.ts'
import { moveOf } from './moved-words.ts'
import { nameless } from './nameless.ts'
import { PersonAside } from './PersonAside.tsx'
import { progressOf, PROGRESS_WORD } from './standing.ts'
import { claimsOf } from './to-claims.ts'
import type { OpenedPerson } from './use-open-person.ts'
import { type Person, usePerson } from './use-person.ts'
import type { MemberDto, PersonDto, Roster } from './use-roster.ts'
import { canSee } from './use-roster.ts'
import * as m from '#messages'

// One person of the round in full, over the list they stand in: what each part
// of the round came to and every claim behind it on the left, what is still
// open and how they came onto the roster on the right. One of their claims
// opens in the same place, and the way back leads here.

const styles = stylex.create({
  state: { fontWeight: 500 },
  due: { color: tokens.warningForeground },
  settled: { color: tokens.successForeground },
  quiet: { color: tokens.mutedForeground, fontVariantNumeric: 'tabular-nums' },
  bones: { display: 'flex', flexDirection: 'column', gap: 18, paddingBlockStart: 22 },
  later: {
    margin: 0,
    paddingBlock: 56,
    textAlign: 'center',
    color: tokens.surfaceMutedForeground,
  },
  // ---- something about them that has to be known first ----
  notice: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 14,
    rowGap: 10,
    marginBlockStart: 14,
    marginBlockEnd: 6,
    paddingBlock: 13,
    paddingInline: 16,
    borderRadius: tokens.radiusLg,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.divider,
    backgroundColor: tokens.surfaceInset,
  },
  waits: {
    borderColor: `color-mix(in oklab, ${tokens.warning} 30%, transparent)`,
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 9%, ${tokens.surface})`,
  },
  said: { minWidth: 0, flexGrow: 1, flexShrink: 1, flexBasis: 240 },
  head: { display: 'flex', alignItems: 'baseline', gap: 12, fontWeight: 600 },
  at: {
    fontSize: 13,
    fontWeight: 400,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  says: { margin: 0, marginBlockStart: 2, overflowWrap: 'anywhere', textWrap: 'pretty' },
  acts: { display: 'flex', flexShrink: 0, gap: 8 },
  // ---- the foot ----
  asOf: {
    display: { default: 'block', [breakpoints.phone]: 'none' },
    minWidth: 0,
    flexGrow: 1,
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  key: {
    height: { default: 36, [breakpoints.phone]: 44 },
    flexGrow: { default: 0, [breakpoints.phone]: 1 },
  },
})

/** the round as a ring: an arc for each of its parts, as long as the most it holds, filled as far as it was reached */
const sharesOf = (statement: Statement): readonly RingShare[] =>
  statement.band !== null
    ? statement.band.map(({ capCents, cents }) => ({
        weight: capCents,
        full: capCents === 0 ? 0 : Math.max(0, cents) / capCents,
      }))
    : // where a part has no most, each is as long as what it came to
      statement.sections.flatMap(({ rows }) =>
        rows.flatMap((row) =>
          row.kind === 'group' && row.depth === 0 && row.cents > 0
            ? [{ weight: row.cents, full: 1 }]
            : [],
        ),
      )

const Bones = () => (
  <div {...stylex.props(styles.bones)}>
    {[46, 72, 58, 64, 40].map((wide) => (
      <Skeleton key={wide} height={16} width={`${String(wide)}%`} />
    ))}
  </div>
)

/** how somebody stands, in a few words with how many claims that is */
function Standing({ claims, removed }: { claims: PersonDto['claims']; removed: boolean }) {
  if (removed) return <span {...stylex.props(styles.state)}>{m.people_offRoster()}</span>
  const progress = progressOf(claims)
  const many = { stuck: claims.stuck, owner: claims.owner, review: claims.review }
  return (
    <span
      data-testid="person-state"
      {...stylex.props(
        styles.state,
        (progress === 'stuck' || progress === 'owner') && styles.due,
        progress === 'done' && styles.settled,
        progress === 'none' && styles.quiet,
      )}
    >
      {progress === 'done' || progress === 'none'
        ? PROGRESS_WORD[progress]()
        : m.people_stateMany({
            state: progress === 'owner' ? m.people_owes() : PROGRESS_WORD[progress](),
            count: many[progress],
          })}
    </span>
  )
}

function Notice({
  member,
  may,
  onDeed,
}: {
  member: MemberDto
  may: boolean
  onDeed: (deed: RosterDeed) => void
}) {
  const when = useWhen()
  const { removed, moved } = member
  if (removed !== null)
    return (
      <div data-testid="person-notice" data-notice="removed" {...stylex.props(styles.notice)}>
        <div {...stylex.props(styles.said)}>
          <div {...stylex.props(styles.head)}>
            {m.people_offRoster()}
            <span {...stylex.props(styles.at)}>{when.moment(Date.parse(removed.at))}</span>
          </div>
          {removed.reason !== null && <p {...stylex.props(styles.says)}>{removed.reason}</p>}
          <p {...stylex.props(styles.says)}>{m.people_offKeeps()}</p>
        </div>
      </div>
    )
  if (moved === null) return null
  const move = moveOf(moved)
  const says =
    moved.kind === 'type'
      ? m.people_noticeType({ was: move.was, now: move.now })
      : moved.kind === 'above'
        ? m.people_noticeAbove({ was: move.was, now: move.nowAbove })
        : moved.kind === 'unit'
          ? m.people_noticeUnit({ was: move.was, now: move.now })
          : m.people_noticeNowhere({ was: move.was, as: moved.kind })
  return (
    <div
      data-testid="person-notice"
      data-notice={moved.kind}
      {...stylex.props(styles.notice, styles.waits)}
    >
      <div {...stylex.props(styles.said)}>
        <div {...stylex.props(styles.head)}>{m.people_movedMark()}</div>
        <p {...stylex.props(styles.says)}>{says}</p>
        {move.cost !== null && <p {...stylex.props(styles.says)}>{move.cost}</p>}
      </div>
      {may && (
        <span {...stylex.props(styles.acts)}>
          {!move.stuck && (
            <Button
              variant="outline"
              onClick={() => onDeed({ kind: 'sync', rows: [moved] })}
              className={stylex.props(styles.key).className}
            >
              {m.placement_sync()}
            </Button>
          )}
          <Button
            variant="outline"
            onClick={() => onDeed({ kind: 'keep', rows: [moved] })}
            className={stylex.props(styles.key).className}
          >
            {m.people_keep()}
          </Button>
        </span>
      )}
    </div>
  )
}

function PersonFace({
  work,
  opened,
  person,
  personId,
  onDeed,
}: {
  work: Roster
  opened: OpenedPerson
  person: Person
  personId: string
  onDeed: (deed: RosterDeed) => void
}) {
  const { batch, begun, contents, may, now } = work
  const failures = useLoadFailure()
  const when = useWhen()
  const navigate = usePageNavigate()
  const { search } = useLocation()
  const { member, account, statement, waits } = person
  const told = member.data
  // what the list has of them already stands there at once
  const row = opened.known
  const said = told ?? row
  const failure =
    person.failed === undefined
      ? null
      : failures.of(person.failed.error, { missing: ['ASSESSMENT_PARTICIPANT_NOT_FOUND'] })
  const reading = (pending: boolean, children: ReactNode) => (
    <AsyncSection
      pending={pending && failure === null}
      error={failure}
      retrying={person.retrying}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={person.again}
      skeleton={<Bones />}
    >
      {children}
    </AsyncSection>
  )
  // the units above everybody are left off here as they are beside the list
  const listed = new Set(unitLines(contents.data?.units ?? []).map(({ id }) => id))
  const units = told?.units ?? []
  const near = units.filter(({ id }) => listed.has(id))
  const path = (near.length > 0 ? near : units.slice(units.length > 1 ? 1 : 0))
    .map(({ name }) => name ?? nameless())
    .join(' / ')
  const removed = told != null && told.removed !== null
  const total = account.data?.total ?? row?.total ?? null
  const facts: readonly SheetFact[] =
    said === undefined || !begun
      ? []
      : [
          ...(total === null ? [] : [{ name: m.people_total(), value: points(total) }]),
          { name: m.people_filed(), value: m.records_many({ count: said.claims.all }) },
          { name: m.people_passed(), value: m.records_many({ count: said.claims.settled }) },
          {
            name: m.people_last(),
            value:
              said.lastAt === null ? m.records_nothingYet() : when.moment(Date.parse(said.lastAt)),
          },
        ]
  const chosen: DeedOn | null =
    said === undefined
      ? null
      : {
          many: 1,
          whom: { participantIds: [personId] },
          named: [
            {
              id: personId,
              name: said.name,
              number: said.businessNo,
              unit: units.at(-1)?.name ?? row?.unitName ?? '',
            },
          ],
        }
  const types = contents.data?.types.length ?? 0
  return (
    <DetailFace
      id={personId}
      label={m.people_person()}
      path={path}
      title={said?.name ?? m.people_person()}
      ring={
        !begun ? null : (
          <ShareRing
            size={60}
            shares={statement === null ? [] : sharesOf(statement)}
            {...(total === null ? {} : { label: m.people_ringSays({ total: points(total) }) })}
          />
        )
      }
      standing={
        said === undefined ? null : (
          <>
            <Standing claims={said.claims} removed={removed} />
            <span {...stylex.props(styles.quiet)}>{said.businessNo}</span>
            {types > 1 && told !== undefined && (
              <span {...stylex.props(styles.quiet)}>{told.userType.name}</span>
            )}
          </>
        )
      }
      facts={facts}
      place={opened.place}
      walk={{ previous: m.people_previous(), next: m.people_next() }}
      main={{
        name: m.participantResults_scoreTab(),
        content: (
          <>
            {told !== undefined && <Notice member={told} may={may} onDeed={onDeed} />}
            {!begun
              ? reading(
                  told === undefined,
                  <p {...stylex.props(styles.later)}>{m.people_later()}</p>,
                )
              : reading(
                  statement === null || told === undefined,
                  statement === null ? null : statement.sections.length === 0 ? (
                    <p {...stylex.props(styles.later)}>{m.people_nothingFiled()}</p>
                  ) : (
                    <StatementTable
                      statement={statement}
                      closed={batch.status === 'archived'}
                      whole
                      onOpen={opened.openClaim}
                    />
                  ),
                )}
          </>
        ),
      }}
      aside={{
        name: waits.length > 0 ? m.people_open() : m.people_record(),
        count: waits.length,
        content:
          told === undefined ? null : (
            <PersonAside member={told} waits={waits} now={now} onOpen={opened.openClaim} />
          ),
      }}
      footLabel="person-acts"
      foot={
        chosen === null ? undefined : (
          <>
            <span {...stylex.props(styles.asOf)}>
              {account.dataUpdatedAt > 0 && begun
                ? m.people_asOf({ at: when.moment(account.dataUpdatedAt) })
                : null}
            </span>
            {may && told !== undefined && (
              <Button
                variant="outline"
                onClick={() => onDeed({ kind: removed ? 'readmit' : 'remove', chosen })}
                className={stylex.props(styles.key).className}
              >
                {removed ? m.people_readmit() : m.people_remove()}
              </Button>
            )}
            {begun && canSee(work) && said!.claims.all > 0 && (
              <Button
                variant="outline"
                onClick={() =>
                  navigate('assessment/batch-claims', claimsOf(batch.id, [personId], search))
                }
                className={stylex.props(styles.key).className}
              >
                {m.people_inClaims()}
              </Button>
            )}
            <Button
              variant="outline"
              onClick={() => onDeed({ kind: 'take', chosen })}
              className={stylex.props(styles.key).className}
            >
              {m.records_export()}
            </Button>
          </>
        )
      }
      onClose={opened.close}
    />
  )
}

export function OpenPerson({
  work,
  opened,
  onDeed,
}: {
  work: Roster
  opened: OpenedPerson
  onDeed: (deed: RosterDeed) => void
}) {
  // the drawer goes away with whatever was in it still there
  const last = useRef({ personId: opened.personId, claimId: opened.claimId })
  if (opened.personId !== null)
    last.current = { personId: opened.personId, claimId: opened.claimId }
  const { personId, claimId } = last.current
  const person = usePerson(work, personId)
  const { place } = useWalk({
    openId: claimId,
    walked: { ids: person.order },
    onOpen: opened.openClaim,
    onTurn: () => {},
  })
  if (personId === null) return null
  return (
    <DetailFrame
      open={opened.personId !== null}
      onClose={opened.close}
      rises
      data-testid="person-sheet"
      data-person={personId}
    >
      {claimId === null ? (
        <PersonFace
          work={work}
          opened={opened}
          person={person}
          personId={personId}
          onDeed={onDeed}
        />
      ) : (
        <OpenClaim
          claimId={claimId}
          batch={work.batch}
          items={person.items}
          groups={person.groups}
          known={person.claims?.find((one) => one.entryId === claimId)}
          place={place}
          up={{
            name: person.member.data?.name ?? opened.known?.name ?? m.people_person(),
            onUp: opened.up,
          }}
          onClose={opened.close}
          onWhom={opened.up}
          onDeed={onDeed}
          onDone={work.refresh}
        />
      )}
    </DetailFrame>
  )
}
