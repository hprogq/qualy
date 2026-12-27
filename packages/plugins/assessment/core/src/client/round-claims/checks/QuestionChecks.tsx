import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { isScaled, LONGEST_FILTER, MOVED, movedColumn } from '@qualy/table'
import {
  type FindingKind,
  FINDINGS_LISTED,
  FINDINGS_MOST,
} from '../../../round-claims/finding-kinds.ts'
import { useWhen } from '@qualy/web-runtime/when'
import { titleOf } from '../../claims/words.ts'
import { type EntryDto, entryStatusMessage } from '../../entry/model.ts'
import { type Column } from '@qualy/web-table/column'
import { fieldColumns } from '../../claims/field-columns.ts'
import { type Filter, filterText, placeChange } from '@qualy/web-table/place'
import { dayNumber, useColumnWords } from '@qualy/web-table/use-column-words'
import type { Deed } from '../deeds.ts'
import type { CheckKind } from '../reads.ts'
import type { ClaimsGo } from '../use-claims-go.ts'
import type { FindingsDto, RoundClaims } from '../use-round-claims.ts'
import { CheckHead, Fine } from './CheckText.tsx'
import { CompareFields } from './CompareFields.tsx'
import { KIND_WORD } from './kinds.ts'
import { FindingGroup } from './FindingGroup.tsx'
import { FoundRow } from './FoundRow.tsx'
import { useCheck } from './use-check.ts'
import * as m from '#messages'

// What one question has of one kind: each thing found with the claims in it,
// what may be done with them, and the ones somebody has looked at already
// put away underneath.

const styles = stylex.create({
  list: { marginBlockStart: 14 },
  key: { height: { default: 32, [breakpoints.phone]: 40 }, paddingInline: 10, fontSize: 13 },
  quiet: { fontWeight: 400, color: tokens.surfaceMutedForeground },
  past: {
    height: 36,
    marginBlockStart: 8,
    marginInlineStart: { default: -10, [breakpoints.phone]: `calc(${layout.pageGutter} - 10px)` },
    paddingInline: 10,
    fontWeight: 400,
    color: tokens.surfaceMutedForeground,
  },
  glyph: {
    width: 14,
    height: 14,
    transitionProperty: { default: 'transform', '@media (prefers-reduced-motion: reduce)': 'none' },
    transitionDuration: '160ms',
  },
  turned: { transform: 'rotate(180deg)' },
  rest: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    paddingBlockStart: 14,
    paddingInline: { default: 0, [breakpoints.phone]: layout.pageGutter },
    fontSize: 13,
    color: tokens.mutedForeground,
  },
})

/** as many other ways of writing a name as are told under it */
const FEW_WAYS = 5

type FoundDto = NonNullable<FindingsDto['differ']>['items'][number]
type ClaimLine = FoundDto['claims'][number]

export function QuestionChecks({
  work,
  go,
  kind,
  findings,
  onOpen,
  onDeed,
}: {
  work: RoundClaims
  go: ClaimsGo
  kind: CheckKind
  findings: FindingsDto
  onOpen: (entryId: string, among?: readonly string[]) => void
  onDeed: (deed: Deed) => void
}) {
  const { place, batch } = work
  const when = useWhen()
  const words = useColumnWords()
  const itemId = place.itemId!
  const { compared } = findings
  const check = useCheck(batch.id, itemId, compared)
  // the first of them stands open, so that what one is made of is seen at once
  const [turned, setTurned] = useState<ReadonlySet<string>>(new Set())
  const [pastOpen, setPastOpen] = useState(false)
  // noting is done for everybody who answers for the round, by whoever runs it
  const notes = batch.capabilities.manage && batch.status !== 'archived'
  const columns = new Map(
    fieldColumns([...findings.by, ...findings.on]).map((column) => [column.key, column]),
  )
  const say = (column: Column | undefined, said: string | null): string =>
    said === null ? m.claims_blank() : column === undefined ? said : words.value(column, said)
  const statusOf = (claim: ClaimLine) =>
    (entryStatusMessage[claim.status as EntryDto['status']] ?? m.entry_statusInReview)()
  const dayOf = (at: string | null) => (at === null ? null : when.day(Date.parse(at)))

  const records = (more: Record<string, string>) => go.toClaims(itemId, 'records', more)
  const see = (name: string, onPress: () => void) => (
    <Button
      variant="ghost"
      onClick={onPress}
      className={stylex.props(styles.key, styles.quiet).className}
    >
      {name}
    </Button>
  )
  const group = (
    of: FindingKind,
    found: FoundDto,
    index: number,
    parts: {
      readonly name: ReactNode
      /** how else it was written */
      readonly about?: string | null
      readonly says?: string
      readonly values?: readonly { readonly said: string; readonly many: number }[]
      readonly foot?: ReactNode
      readonly row: (claim: ClaimLine) => Omit<Parameters<typeof FoundRow>[0], 'who' | 'onOpen'>
      /** leads to the records of its claims; none where no filter finds just those */
      readonly onList: (() => void) | null
      readonly more?: ReactNode
    },
  ) => {
    const first = index === 0 && found.checked === null
    const open = first !== turned.has(found.key)
    const among = found.claims.map(({ entryId }) => entryId)
    return (
      <FindingGroup
        key={found.key}
        id={found.key}
        name={parts.name}
        about={[
          parts.about ?? null,
          found.checked === null
            ? null
            : m.records_checkedBy({
                name: found.checked.byName ?? '',
                at: when.moment(Date.parse(found.checked.at)),
              }),
        ].filter((one) => one !== null)}
        {...(parts.values === undefined ? {} : { values: parts.values })}
        {...(parts.says === undefined ? {} : { says: parts.says })}
        open={open}
        onToggle={() => {
          const next = new Set(turned)
          if (!next.delete(found.key)) next.add(found.key)
          setTurned(next)
        }}
        foot={
          <>
            {parts.foot}
            {found.more > 0 && m.records_moreClaims({ count: found.more })}
          </>
        }
        keys={
          <>
            {parts.onList !== null && see(m.records_inRecords(), parts.onList)}
            {notes &&
              see(found.checked === null ? m.records_check() : m.records_uncheck(), () =>
                check.mutate({ kind: of, found, checked: found.checked === null }),
              )}
            {parts.more}
          </>
        }
      >
        {found.claims.map((claim) => (
          <FoundRow
            key={claim.entryId}
            who={claim.participantName}
            {...parts.row(claim)}
            onOpen={() => onOpen(claim.entryId, among)}
          />
        ))}
      </FindingGroup>
    )
  }

  const listed = (
    of: FindingKind,
    partsOf: (found: FoundDto) => Parameters<typeof group>[3],
    fine: ReactNode,
  ) => {
    const found = findings[of]
    const items = found?.items ?? []
    const open = items.filter((one) => one.checked === null)
    const past = items.filter((one) => one.checked !== null)
    const checked = found === null ? 0 : found.many - found.open.many
    const now = place.groups ?? FINDINGS_LISTED
    /** the way to those that are not listed yet */
    const onward = (left: number) =>
      left > 0 && (
        <div {...stylex.props(styles.rest)}>
          {now < FINDINGS_MOST && (
            <Button
              variant="outline"
              disabled={work.ofQuestion.isFetching}
              onClick={() => go.update({ groups: String(now + FINDINGS_LISTED) })}
              className={stylex.props(styles.key).className}
            >
              {m.person_loadMore()}
            </Button>
          )}
          {m.records_moreGroups({ count: left })}
        </div>
      )
    return (
      <>
        {items.length === 0 && fine}
        {items.length > 0 && open.length === 0 && <Fine>{m.records_fineChecked()}</Fine>}
        <div {...stylex.props(styles.list)}>
          {open.map((one, index) => group(of, one, index, partsOf(one)))}
        </div>
        {onward((found?.open.many ?? 0) - open.length)}
        {checked > 0 && (
          <>
            <Button
              variant="ghost"
              aria-expanded={pastOpen}
              onClick={() => setPastOpen(!pastOpen)}
              className={stylex.props(styles.past).className}
            >
              {m.records_checkedMany({ count: checked })}
              <ChevronDownIcon
                aria-hidden
                {...stylex.props(styles.glyph, pastOpen && styles.turned)}
              />
            </Button>
            {pastOpen && past.map((one, index) => group(of, one, index, partsOf(one)))}
            {pastOpen && onward(checked - past.length)}
          </>
        )}
      </>
    )
  }

  if (kind === 'differ' && compared !== null) {
    const by = compared.by.flatMap((key) => columns.get(key) ?? [])
    const on = columns.get(compared.on)
    const named = by.map(({ name }) => name).join(m.records_pause())
    const whole = place.people.length === 0
    const told = compared.fields.find(({ column }) => column === compared.on)
    /** what a group says alike, in words */
    const said = (values: readonly string[]) =>
      by.map((column, at) => say(column, values[at] ?? null)).join(m.records_comma())
    /**
     * The records that say it, however it was written; null where that is more
     * than can be asked for. A list goes by what was determined, so what was
     * filed in the field that is compared is no part of it.
     */
    const those = ({ words: most, others, ways }: FoundDto): Filter | null => {
      const filter: Filter = Object.fromEntries(
        by.flatMap((column, at): [string, Filter[string]][] => {
          if (column.key === compared.on) return []
          const values = [...new Set([most, ...others].map((one) => one[at] ?? ''))]
          if (!isScaled(column.kind)) return [[column.key, values]]
          const at_ = column.kind === 'date' ? dayNumber(values[0]!) : Number(values[0])
          return Number.isFinite(at_) ? [[column.key, { from: at_, to: at_ }]] : []
        }),
      )
      const asked = filterText(filter)
      return ways > others.length || asked === '' || asked.length > LONGEST_FILTER ? null : filter
    }
    return (
      <>
        <CheckHead
          title={KIND_WORD.differ()}
          says={(by.some((column) => column.kind === 'text')
            ? m.records_differSaysLoose
            : m.records_differSaysOf)({ by: named, on: on?.name ?? '' })}
        >
          <CompareFields
            findings={findings}
            compared={compared}
            whole={whole}
            onLayBy={(keys) => go.update({ by: keys.join(','), groups: '' })}
            onCompareIn={(key) => go.update({ on: key, groups: '' })}
          />
        </CheckHead>
        {listed(
          'differ',
          (found) => {
            const [most] = found.values
            const others = found.others.slice(0, FEW_WAYS).map(said)
            const filter = those(found)
            return {
              name: said(found.words),
              about:
                others.length === 0
                  ? null
                  : found.ways > others.length
                    ? m.records_otherWaysMore({
                        names: others.join(m.records_pause()),
                        count: found.ways,
                      })
                    : m.records_otherWays({ names: others.join(m.records_pause()) }),
              values: found.values.map((value) => ({
                said: say(on, value.said),
                many: value.many,
              })),
              foot:
                most === undefined
                  ? null
                  : m.records_othersAre({ count: most.many, value: say(on, most.said) }),
              row: (claim) => ({
                under: claim.unitName,
                was: claim.was === null ? null : say(on, claim.was),
                now: say(on, claim.said),
                odd: true,
                why: claim.why,
                by: claim.byName,
                at: dayOf(claim.determinedAt),
              }),
              onList: filter === null ? null : () => records(placeChange({ filter })),
              more: (
                <Button
                  variant="outline"
                  onClick={() =>
                    onDeed({
                      kind: 'reopen',
                      others: 0,
                      on: found.claims.map((claim) => ({
                        entryId: claim.entryId,
                        says: [
                          claim.participantName,
                          claim.unitName,
                          titleOf(claim.name, claim.itemTitle),
                        ]
                          .filter((one) => one !== null && one !== '')
                          .join(m.records_comma()),
                        stands: claim.status === 'rejected' ? 'refused' : 'passed',
                      })),
                    })
                  }
                  className={stylex.props(styles.key).className}
                >
                  {m.staff_reopenTitle()}
                </Button>
              ),
            }
          },
          <Fine>
            {!whole
              ? m.records_fineDiffer()
              : (told?.compared ?? 0) === 0
                ? m.records_fineNoneAlike({ by: named })
                : m.records_fineDifferAll({ count: told?.compared ?? 0 })}
          </Fine>,
        )}
      </>
    )
  }
  if (kind === 'again')
    return (
      <>
        <CheckHead title={KIND_WORD.again()} says={m.records_againSays()} />
        {listed(
          'again',
          (found) => ({
            name: [found.claims[0]?.participantName, found.name]
              .filter(Boolean)
              .join(m.records_comma()),
            says: m.records_many({ count: found.many }),
            row: (claim) => ({
              under: claim.unitName,
              now: statusOf(claim),
              why: m.records_filedAt({ at: when.moment(Date.parse(claim.filedAt)) }),
              by: claim.byName,
              at: dayOf(claim.determinedAt),
            }),
            onList: () => records({ who: found.claims[0]?.participantId ?? '' }),
          }),
          <Fine>{m.records_fineAgain()}</Fine>,
        )}
      </>
    )
  if (kind === 'files')
    return (
      <>
        <CheckHead title={KIND_WORD.files()} says={m.records_filesSays()} />
        {listed(
          'files',
          (found) => ({
            name: found.name,
            says:
              found.people === 1
                ? m.records_onePerson({ count: found.many })
                : m.records_people({ count: found.people }),
            row: (claim) => ({
              under: claim.unitName,
              now: statusOf(claim),
              // the same file may stand under another question
              why:
                claim.itemId === itemId
                  ? titleOf(claim.name, claim.itemTitle)
                  : [claim.itemTitle, titleOf(claim.name, '')]
                      .filter((one) => one !== '')
                      .join(m.records_comma()),
              by: claim.byName,
              at: dayOf(claim.determinedAt ?? claim.filedAt),
            }),
            onList: () =>
              go.toClaims(
                // on several questions, all of them are where its claims are
                found.claims.every((claim) => claim.itemId === itemId) ? itemId : null,
                'records',
                {
                  who: [...new Set(found.claims.map((claim) => claim.participantId))]
                    .slice(0, 50)
                    .join(','),
                },
              ),
          }),
          <Fine>{m.records_fineFiles()}</Fine>,
        )}
      </>
    )
  const moved = findings.moved ?? []
  return (
    <>
      <CheckHead title={KIND_WORD.moved()} says={m.records_movedSays()} />
      {moved.length === 0 && <Fine>{m.records_fineMoved()}</Fine>}
      <div {...stylex.props(styles.list)}>
        {moved.map(({ column: key, many, claims }, index) => {
          const column = columns.get(key)
          const open = (index === 0) !== turned.has(key)
          const among = claims.map(({ entryId }) => entryId)
          return (
            <FindingGroup
              key={key}
              id={key}
              name={column?.name ?? key}
              says={m.records_many({ count: many })}
              open={open}
              onToggle={() => {
                const next = new Set(turned)
                if (!next.delete(key)) next.add(key)
                setTurned(next)
              }}
              foot={
                many > claims.length ? m.records_moreClaims({ count: many - claims.length }) : null
              }
              keys={see(m.records_inRecords(), () =>
                records(placeChange({ filter: { [movedColumn(key)]: [MOVED] } })),
              )}
            >
              {claims.map((claim) => (
                <FoundRow
                  key={claim.entryId}
                  who={claim.participantName}
                  under={[claim.unitName, titleOf(claim.name, claim.itemTitle)]
                    .filter((one) => one !== null && one !== '')
                    .join(m.records_comma())}
                  was={say(column, claim.was)}
                  now={say(column, claim.said)}
                  why={claim.why}
                  by={claim.byName}
                  at={dayOf(claim.determinedAt)}
                  onOpen={() => onOpen(claim.entryId, among)}
                />
              ))}
            </FindingGroup>
          )
        })}
      </div>
    </>
  )
}
