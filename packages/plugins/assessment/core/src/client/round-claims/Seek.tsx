import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { SearchIcon, XIcon } from 'lucide-react'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { SuggestField, type SuggestionGroup } from '@qualy/ui/suggest-field'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { assessmentApi } from '../api.ts'
import { Marked } from '@qualy/web-table/marked'
import { useFind } from '@qualy/web-table/use-find'
import type { TableMoves } from '@qualy/web-table/use-place'
import type { ClaimsGo } from './use-claims-go.ts'
import type { ClaimantDto, RoundClaims } from './use-round-claims.ts'
import * as m from '#messages'

// The field that finds a claim by anything that is in it, and a person by
// their name or number.
//
// Words are looked for as they are typed. What they may mean stands under the
// field: whoever is chosen there is kept in it as a tag, by who they are and
// not by what they are called, so two people of one name are never read as
// one (§32.122).

const styles = stylex.create({
  field: { width: { default: 312, [breakpoints.phone]: '100%' } },
  glyph: { width: 15, height: 15 },
  tag: {
    display: 'inline-flex',
    maxWidth: '70%',
    height: { default: 26, [breakpoints.phone]: 32 },
    flexShrink: 0,
    alignItems: 'center',
    gap: 6,
    paddingInlineStart: 8,
    borderRadius: 6,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    whiteSpace: 'nowrap',
    backgroundColor: tokens.surfaceInset,
  },
  tagName: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', fontWeight: 500 },
  tagMore: { flexShrink: 0, fontSize: 12.5, color: tokens.mutedForeground },
  drop: {
    display: 'grid',
    width: { default: 24, [breakpoints.phone]: 32 },
    height: { default: 24, [breakpoints.phone]: 30 },
    flexShrink: 0,
    placeItems: 'center',
    borderRadius: 6,
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  cross: { width: 12, height: 12 },
  // ---- the lines under the field ----
  line: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexWrap: { default: 'nowrap', [breakpoints.phone]: 'wrap' },
    alignItems: 'baseline',
    columnGap: 10,
  },
  words: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  name: { flexShrink: 0, fontWeight: 500 },
  number: { flexShrink: 0, fontSize: 13, color: tokens.surfaceMutedForeground },
  unit: {
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: { default: 0, [breakpoints.phone]: '100%' },
    order: { default: 0, [breakpoints.phone]: 1 },
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  many: {
    flexShrink: 0,
    marginInlineStart: 'auto',
    fontSize: 13,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
})

const WORDS = 'words'
const WHO = 'who:'
const BY = 'by:'
/** as many reviewers as are offered beside the participants */
const FEW_DOERS = 4

/** the people somebody chose, as the field keeps them: the first by name, the others by how many */
function Tag({ people, onDrop }: { people: readonly ClaimantDto[]; onDrop: () => void }) {
  const [first] = people
  if (first === undefined) return null
  const all = people.map(({ name, businessNo }) => [name, businessNo].filter(Boolean).join(' '))
  return (
    <span data-testid="chosen-people" title={all.join('\n')} {...stylex.props(styles.tag)}>
      <span {...stylex.props(styles.tagName)}>{first.name}</span>
      <span {...stylex.props(styles.tagMore)}>
        {people.length === 1 ? first.businessNo : m.records_andOthers({ count: people.length })}
      </span>
      <button
        type="button"
        aria-label={m.records_dropPeople()}
        onClick={onDrop}
        {...stylex.props(styles.drop)}
      >
        <XIcon aria-hidden {...stylex.props(styles.cross)} />
      </button>
    </span>
  )
}

const Many = ({ children }: { children: ReactNode }) => (
  <span {...stylex.props(styles.many)}>{children}</span>
)

export function Seek({
  work,
  go,
  moves,
  onWords,
}: {
  work: RoundClaims
  go: ClaimsGo
  moves: TableMoves
  /** the words are settled on as they are: a phone goes from the field to the list */
  onWords?: (() => void) | undefined
}) {
  const { batch, place } = work
  const { people, table } = place
  const ofActs = place.view === 'acts'
  const query = useApiQuery(assessmentApi)
  const [typed, setTyped] = useState(false)
  const find = useFind(table.search, (search) => moves.go({ search }))
  const words = table.search.trim()
  const asked = useQuery({
    ...query.assessment.findClaimants.queryOptions({
      params: { batchId: batch.id },
      query: {
        search: words,
        ...(people.length === 0 ? {} : { people }),
        ...(ofActs
          ? { among: 'acts' as const }
          : place.itemId === null
            ? {}
            : { itemId: place.itemId }),
      },
    }),
    // an address that brings its own words with it asks nobody what they mean
    enabled: typed && words !== '',
    staleTime: 30_000,
    placeholderData: (before) => before,
  })
  const chosen = work.contents.data?.people ?? []
  const settled = find.value.trim() === words && !asked.isPlaceholderData
  const answer = words === '' ? undefined : asked.data
  const lower = words.toLocaleLowerCase()
  const found = answer?.people ?? []
  const exact = found.filter(
    ({ name, businessNo }) =>
      name.toLocaleLowerCase() === lower || businessNo?.toLocaleLowerCase() === lower,
  )
  const doers = !ofActs
    ? []
    : (work.acts.data?.doers ?? [])
        .filter(({ name }) => name?.toLocaleLowerCase().includes(lower) === true)
        .slice(0, FEW_DOERS)
  const count = (many: number) => m.records_many({ count: many })
  const groups: readonly SuggestionGroup[] =
    answer === undefined
      ? []
      : [
          {
            id: 'words',
            items: [
              {
                value: WORDS,
                content: (
                  <span {...stylex.props(styles.line)}>
                    <span {...stylex.props(styles.words)}>
                      {(ofActs ? m.records_holdingActs : m.records_holding)({
                        words: find.value.trim(),
                      })}
                    </span>
                    {settled && <Many>{count(answer.many)}</Many>}
                  </span>
                ),
              },
            ],
          },
          {
            id: 'doers',
            name: m.records_reviewer(),
            items: doers.map((doer) => ({
              value: `${BY}${doer.id}`,
              content: (
                <span {...stylex.props(styles.line)}>
                  <span {...stylex.props(styles.name)}>
                    <Marked text={doer.name ?? ''} sought={words} />
                  </span>
                  <Many>{count(doer.many)}</Many>
                </span>
              ),
            })),
          },
          {
            id: 'people',
            name: m.records_participant(),
            items: found.map((one) => ({
              value: `${WHO}${one.participantId}`,
              content: (
                <span {...stylex.props(styles.line)}>
                  <span {...stylex.props(styles.name)}>
                    <Marked text={one.name} sought={words} />
                  </span>
                  <span {...stylex.props(styles.number)}>
                    <Marked text={one.businessNo ?? ''} sought={words} />
                  </span>
                  <span {...stylex.props(styles.unit)}>{one.unitName}</span>
                  <Many>
                    {one.many === 0
                      ? (ofActs ? m.records_noActs : m.records_noClaims)()
                      : count(one.many)}
                  </Many>
                </span>
              ),
            })),
          },
        ]
  const more = (answer?.found ?? 0) > found.length ? answer!.found : null
  const [only] = exact
  return (
    <SuggestField
      aria-label={(ofActs ? m.records_findActs : m.records_find)()}
      placeholder={(people.length > 0
        ? m.records_claim
        : ofActs
          ? m.records_findActsHint
          : m.records_findHint)()}
      input={{
        ...find,
        onChange: (event) => {
          setTyped(true)
          find.onChange(event)
        },
      }}
      lead={<SearchIcon aria-hidden {...stylex.props(styles.glyph)} />}
      tags={
        chosen.length === 0 || people.length === 0 ? undefined : (
          <Tag people={chosen} onDrop={() => go.update({ who: '', page: '' })} />
        )
      }
      groups={groups}
      // somebody's whole number, or a name only one person has, is them
      likely={
        settled && exact.length === 1 && only !== undefined ? `${WHO}${only.participantId}` : WORDS
      }
      note={more === null ? undefined : m.records_moreFound({ count: more })}
      onPick={(value) => {
        if (value.startsWith(WHO))
          go.update({
            who: [...people, value.slice(WHO.length)].join(','),
            ...{ q: '', unit: '', page: '' },
          })
        else if (value.startsWith(BY))
          moves.go({
            search: '',
            filter: { ...table.filter, by: [value.slice(BY.length)] },
          })
        else onWords?.()
      }}
      onDropLast={
        people.length === 0
          ? undefined
          : () => go.update({ who: people.slice(0, -1).join(','), page: '' })
      }
      xstyle={styles.field}
    />
  )
}
