import { hashCanonicalJson } from '@qualy/value-schema/hash'
import type { FieldColumn } from '../claims-table/columns.ts'
import type { QuestionColumns } from '../claims-table/versions-db.ts'
import { identityPartsOf } from '../entry/identity.ts'
import type { FindingKind } from './finding-kinds.ts'
import type {
  BesideAnother,
  CheckedRow,
  FiledFile,
  FoundClaim,
  NamedAlike,
  Pair,
} from './findings-db.ts'

// What is worth another look among the claims of a round, worked out from
// them each time.
//
// Claims are laid together by the words they were filed in, so what is
// written two ways is two things to this, and it finds a part of what there
// is. It decides nothing and changes no figure: somebody looks, and says so.

/** one thing to look at */
export interface Finding {
  readonly kind: FindingKind
  /** which one it is, whoever reads it and however many claims are in it */
  readonly key: string
  /** what the claims in it consist of; the same word as long as nothing joins them */
  readonly stamp: string
  /** the questions its claims are on */
  readonly itemIds: readonly string[]
  readonly claims: readonly FoundClaim[]
  /** the words the claims say alike */
  readonly name: string | null
  /** what they were determined as, the most frequent first; only where that is what differs */
  readonly values: readonly { readonly said: string; readonly claims: readonly FoundClaim[] }[]
  /** a file of those that are one, for its name */
  readonly attachmentId: string | null
}

const stampOf = (claims: readonly FoundClaim[]) =>
  hashCanonicalJson(claims.map(({ fact }) => fact).toSorted())

/** the fields claims may be laid together by, and the ones they may be compared in */
export const comparable = (fields: readonly FieldColumn[]) => ({
  by: fields.filter(({ kind, staff }) => !staff && (kind === 'text' || kind === 'choice')),
  on: fields.filter(({ judged, staff }) => !staff && judged.length > 0),
})

/**
 * What claims are compared by until somebody chooses: the first words filed,
 * and the first field somebody determines. A field the question tells claims
 * apart by is the last to be compared in: a contest won at two levels is two
 * claims, and that their levels differ is what they say. A question without
 * either compares nothing.
 */
export const usualPair = ({
  fields,
  namedBy,
}: Pick<QuestionColumns, 'fields' | 'namedBy'>): Pair | null => {
  const { by, on } = comparable(fields)
  const words = by.find(({ kind }) => kind === 'text')
  const judged = on.filter((field) => field !== words)
  const first = judged.find(({ key }) => !namedBy.has(key)) ?? judged[0]
  return words === undefined || first === undefined ? null : { by: words, on: first }
}

/** the pair somebody chose, where the question has both */
export const pairOf = (
  question: Pick<QuestionColumns, 'fields' | 'namedBy'>,
  chosen: { readonly by?: string | undefined; readonly on?: string | undefined },
): Pair | null => {
  const usual = usualPair(question)
  if (chosen.by === undefined && chosen.on === undefined) return usual
  const { by, on } = comparable(question.fields)
  const [first, second] = [
    chosen.by === undefined ? usual?.by : by.find(({ key }) => key === chosen.by),
    chosen.on === undefined ? usual?.on : on.find(({ key }) => key === chosen.on),
  ]
  return first === undefined || second === undefined || first === second
    ? null
    : { by: first, on: second }
}

/** two ways of writing one figure are one value */
const sameAs = (kind: FieldColumn['kind']) => (said: string) =>
  kind === 'number' && said.trim() !== '' && Number.isFinite(Number(said))
    ? String(Number(said))
    : said

/** the names under which claims were determined differently, the largest first */
export const determinedDifferently = (
  itemId: string,
  { by, on }: Pair,
  groups: readonly NamedAlike[],
): readonly Finding[] => {
  const key = sameAs(on.kind)
  return groups
    .flatMap((group): readonly Finding[] => {
      const values = new Map<string, { said: string; claims: FoundClaim[] }>()
      for (const { id, fact, said } of group.claims ?? []) {
        const value = values.get(key(said))
        if (value === undefined) values.set(key(said), { said, claims: [{ id, fact }] })
        else value.claims.push({ id, fact })
      }
      if (values.size < 2) return []
      const claims = [...values.values()].flatMap((value) => value.claims)
      return [
        {
          kind: 'differ',
          key: hashCanonicalJson(['differ', itemId, by.key, on.key, group.name]),
          stamp: stampOf(claims),
          itemIds: [itemId],
          claims,
          name: group.name,
          values: [...values.values()].toSorted((a, b) => b.claims.length - a.claims.length),
          attachmentId: null,
        },
      ]
    })
    .toSorted((a, b) => b.claims.length - a.claims.length)
}

/**
 * Whether what differs is worth raising by itself: only where two names in
 * three agree at the least. A team has one head and three members, and that
 * their places in it were determined differently is no finding; whoever
 * thinks otherwise chooses the fields, and sees all of them.
 */
export const raisedByItself = (compared: number, differing: number): boolean =>
  compared > 0 && differing <= compared / 3

/** the claims of one person on one question that the question cannot tell apart */
export const filedAgain = (
  claims: readonly BesideAnother[],
  questions: ReadonlyMap<string, QuestionColumns>,
): readonly Finding[] => {
  const groups = new Map<string, { name: string; claims: BesideAnother[] }>()
  for (const claim of claims) {
    const form = questions.get(claim.itemId)?.forms.get(claim.revisionId)
    if (form === undefined) continue
    const parts = identityPartsOf({ ...form, payload: claim.payload })
    // a claim that says nothing of itself is not the same as another that does not
    if (parts.length === 0) continue
    const key = hashCanonicalJson([
      'again',
      claim.itemId,
      claim.participantId,
      ...parts.map(({ label, value }) => [label, value]),
    ])
    const group = groups.get(key)
    if (group === undefined) groups.set(key, { name: parts[0]!.value, claims: [claim] })
    else group.claims.push(claim)
  }
  return [...groups]
    .flatMap(([key, { name, claims: alike }]): readonly Finding[] =>
      alike.length < 2
        ? []
        : [
            {
              kind: 'again',
              key,
              stamp: stampOf(alike),
              itemIds: [alike[0]!.itemId],
              claims: alike.map(({ id, fact }) => ({ id, fact })),
              name,
              values: [],
              attachmentId: null,
            },
          ],
    )
    .toSorted((a, b) => b.claims.length - a.claims.length)
}

/** the files handed in with more than one claim */
export const handedInTwice = (
  files: readonly FiledFile[],
  shared: readonly { readonly content: string; readonly attachmentIds: readonly string[] }[],
): readonly Finding[] => {
  const contentOf = new Map(
    shared.flatMap(({ content, attachmentIds }) => attachmentIds.map((id) => [id, content])),
  )
  const groups = new Map<string, FiledFile[]>()
  for (const file of files) {
    const content = contentOf.get(file.attachmentId) ?? file.attachmentId
    const group = groups.get(content)
    if (group === undefined) groups.set(content, [file])
    else group.push(file)
  }
  return [...groups]
    .flatMap(([content, held]): readonly Finding[] => {
      const claims = new Map(held.map((file) => [file.id, file]))
      if (claims.size < 2) return []
      const alike = [...claims.values()].map(({ id, fact }) => ({ id, fact }))
      return [
        {
          kind: 'files',
          key: hashCanonicalJson(['files', content]),
          stamp: stampOf(alike),
          itemIds: [...new Set(held.map(({ itemId }) => itemId))],
          claims: alike,
          name: null,
          values: [],
          attachmentId: held[0]!.attachmentId,
        },
      ]
    })
    .toSorted((a, b) => b.claims.length - a.claims.length)
}

/** what somebody noted about a finding, as long as nothing has joined it since */
export const checkOf = (
  finding: Pick<Finding, 'kind' | 'key' | 'claims'>,
  checked: readonly CheckedRow[],
): CheckedRow | null => {
  const note = checked.find((one) => one.kind === finding.kind && one.finding === finding.key)
  return note !== undefined && finding.claims.every(({ fact }) => note.covers.has(fact))
    ? note
    : null
}
