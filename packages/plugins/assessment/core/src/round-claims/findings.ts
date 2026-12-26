import { hashCanonicalJson } from '@qualy/value-schema/hash'
import type { FieldColumn } from '../claims-table/columns.ts'
import type { QuestionColumns } from '../claims-table/versions-db.ts'
import { identityPartsOf } from '../entry/identity.ts'
import type { FindingKind } from './finding-kinds.ts'
import type {
  Agreement,
  BesideAnother,
  CheckedRow,
  FiledFile,
  FoundClaim,
  NamedAlike,
} from './findings-db.ts'

// What is worth another look among the claims of a round, worked out from
// them each time.
//
// Claims are laid together by what they say in words, but for an edition, a
// year and the marks around them. What is written two ways beyond
// that is two things to this, and it finds a part of what there is. It
// decides nothing and changes no figure: somebody looks, and says so. And it
// keeps nothing back: whatever may be compared is, and is told.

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
  /** the words the claims say alike, where it is one word */
  readonly name: string | null
  /** what they say in each field they were laid together by, and how else it was written */
  readonly words: readonly string[]
  readonly others: readonly (readonly string[])[]
  /** what they were determined as, the most frequent first; only where that is what differs */
  readonly values: readonly { readonly said: string; readonly claims: readonly FoundClaim[] }[]
  /** a file of those that are one, for its name */
  readonly attachmentId: string | null
}

const stampOf = (claims: readonly FoundClaim[]) =>
  hashCanonicalJson(claims.map(({ fact }) => fact).toSorted())

/** which fields claims are laid together by, and the one they should then agree in */
export interface Comparison {
  readonly by: readonly FieldColumn[]
  readonly on: FieldColumn
}

/**
 * The fields claims may be laid together by, which is anything but files, and
 * the ones they may be compared in, which is anything somebody determined.
 */
export const comparable = (fields: readonly FieldColumn[]) => ({
  by: fields.filter(({ kind }) => kind !== 'files'),
  on: fields.filter(({ judged }) => judged.length > 0),
})

/**
 * What claims are laid together by until somebody chooses: what the question
 * calls a claim by in the first place, which is its name on every list, or
 * the first words filed.
 */
export const usualBy = ({
  fields,
  namedBy,
}: Pick<QuestionColumns, 'fields' | 'namedBy'>): FieldColumn | null => {
  const words = fields.filter(({ kind, staff }) => !staff && (kind === 'text' || kind === 'choice'))
  const called = [...namedBy].flatMap((key) => words.find((field) => field.key === key) ?? [])
  return called[0] ?? words.find(({ kind }) => kind === 'text') ?? words[0] ?? null
}

/** the fields somebody chose to lay claims together by, or the usual one; null where there is none */
export const chosenBy = (
  question: Pick<QuestionColumns, 'fields' | 'namedBy'>,
  keys: readonly string[] | undefined,
): readonly FieldColumn[] | null => {
  const chosen = comparable(question.fields).by.filter(({ key }) => keys?.includes(key) === true)
  if (chosen.length > 0) return chosen
  const usual = usualBy(question)
  return usual === null ? null : [usual]
}

/**
 * The field to look at first: the one in which most names agree and some do
 * not, for that is where something went wrong. Everybody has a place of their
 * own in a team, and hardly a name agrees in it.
 */
export const usualOn = (
  on: readonly FieldColumn[],
  agreements: readonly Pick<Agreement, 'column' | 'compared' | 'differing'>[],
): FieldColumn | null => {
  let first: { readonly field: FieldColumn; readonly share: number } | null = null
  for (const field of on) {
    const told = agreements.find(({ column }) => column === field.key)
    if (told === undefined || told.differing === 0) continue
    const share = told.differing / told.compared
    if (first === null || share < first.share) first = { field, share }
  }
  return first?.field ?? on[0] ?? null
}

/** with fewer names than this, that most of them differ says nothing yet */
const ENOUGH = 10

/**
 * Whether what differs asks for a look by itself. A field most names differ
 * in tells people apart and not activities: what is found in it is listed
 * like everything else, only without a mark that calls for somebody.
 */
export const callsForALook = ({
  compared,
  differing,
}: Pick<Agreement, 'compared' | 'differing'>): boolean =>
  differing > 0 && (compared < ENOUGH || differing * 2 <= compared)

/** two ways of writing one figure are one value */
const sameAs = (kind: FieldColumn['kind']) => (said: string) =>
  kind === 'number' && said.trim() !== '' && Number.isFinite(Number(said))
    ? String(Number(said))
    : said

/** the names under which claims were determined differently, the largest first */
export const determinedDifferently = (
  itemId: string,
  { by, on }: Comparison,
  groups: readonly NamedAlike[],
): readonly Finding[] => {
  const key = sameAs(on.kind)
  return groups
    .flatMap((group): readonly Finding[] => {
      const values = new Map<string, { said: string; claims: FoundClaim[] }>()
      for (const { said, ...claim } of group.claims) {
        const value = values.get(key(said))
        if (value === undefined) values.set(key(said), { said, claims: [claim] })
        else value.claims.push(claim)
      }
      if (values.size < 2) return []
      const claims = [...values.values()].flatMap((value) => value.claims)
      const written = group.words.join('\n')
      return [
        {
          kind: 'differ',
          key: hashCanonicalJson([
            'differ',
            itemId,
            by.map((field) => field.key),
            on.key,
            group.key,
          ]),
          stamp: stampOf(claims),
          itemIds: [itemId],
          claims,
          name: null,
          words: group.words,
          others: group.spellings.filter((words) => words.join('\n') !== written),
          values: [...values.values()].toSorted((a, b) => b.claims.length - a.claims.length),
          attachmentId: null,
        },
      ]
    })
    .toSorted((a, b) => b.claims.length - a.claims.length)
}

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
      claim.person,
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
              claims: alike.map(({ id, fact, person }) => ({ id, fact, person })),
              name,
              words: [],
              others: [],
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
      const alike = [...claims.values()].map(({ id, fact, person }) => ({ id, fact, person }))
      return [
        {
          kind: 'files',
          key: hashCanonicalJson(['files', content]),
          stamp: stampOf(alike),
          itemIds: [...new Set(held.map(({ itemId }) => itemId))],
          claims: alike,
          name: null,
          words: [],
          others: [],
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
