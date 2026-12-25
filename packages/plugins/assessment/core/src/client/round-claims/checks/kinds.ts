import type { RingTone } from '@qualy/ui/ring'
import type { CheckKind, ClaimsPlace } from '../reads.ts'
import { openOf } from '../to-check.ts'
import type { FindingsDto, RoundFindingsDto } from '../use-round-claims.ts'
import * as m from '#messages'

// The kinds of things worth another look, and how much of each there is in a
// few words.

/** a kind of finding: how much of it there is, in how many words */
export interface KindLine {
  readonly kind: CheckKind
  readonly name: string
  readonly about: string
  readonly many: number
}

/** clear, or something there that wants looking at; what was merely changed wants nothing */
export const kindRing = ({ kind, many }: Pick<KindLine, 'kind' | 'many'>): readonly RingTone[] =>
  many === 0 ? ['settled'] : kind === 'moved' ? ['past'] : ['due', 'due', 'due']

export const KIND_WORD: Readonly<Record<CheckKind, () => string>> = {
  differ: () => m.records_differ(),
  again: () => m.records_again(),
  files: () => m.records_sameFile(),
  moved: () => m.records_movedKind(),
}

type FindingsOf = NonNullable<FindingsDto['differ']>

/** the ones nobody has looked at yet, of those that are listed */
const openIn = (found: FindingsOf) => found.items.filter((one) => one.checked === null)

/** the claims that were not determined as most of theirs were */
const oddIn = (found: FindingsOf): number =>
  openIn(found).reduce((sum, one) => sum + one.many - (one.values[0]?.many ?? 0), 0)

/** what one question has of each kind that can be looked for on it */
export const kindsOn = (findings: FindingsDto): readonly KindLine[] => {
  const line = (kind: CheckKind, many: number, about: string): KindLine => ({
    kind,
    name: KIND_WORD[kind](),
    many,
    about: many === 0 ? (kind === 'moved' ? m.records_noneMoved : m.records_noneFound)() : about,
  })
  const { differ, again, files, moved } = findings
  return [
    ...(differ === null
      ? []
      : [
          line(
            'differ',
            openOf(findings, 'differ'),
            m.records_differAbout({ count: openIn(differ).length, claims: oddIn(differ) }),
          ),
        ]),
    ...(again === null
      ? []
      : [
          line(
            'again',
            openOf(findings, 'again'),
            m.records_againAbout({
              count: new Set(openIn(again).flatMap(({ claims }) => claims[0]?.participantId ?? []))
                .size,
            }),
          ),
        ]),
    ...(files === null
      ? []
      : [
          line(
            'files',
            openOf(findings, 'files'),
            m.records_filesAbout({
              count: openIn(files).reduce((sum, one) => sum + one.many, 0),
            }),
          ),
        ]),
    ...(moved === null ? [] : [line('moved', findings.movedClaims, m.records_movedAbout())]),
  ]
}

/** how many of a kind a question has, with the word for what is counted */
export const ofKind = (kind: CheckKind, count: number): string =>
  kind === 'differ'
    ? m.records_groups({ count })
    : kind === 'files'
      ? m.records_files({ count })
      : kind === 'again'
        ? m.records_groups({ count })
        : m.records_many({ count })

/** what the whole round has of each kind */
export const kindsOver = (findings: RoundFindingsDto): readonly KindLine[] =>
  (['differ', 'again', 'files', 'moved'] as const).map((kind) => {
    const found = findings[kind]
    return {
      kind,
      name: KIND_WORD[kind](),
      about:
        found.length === 0 ? m.records_noneFound() : m.records_onQuestions({ count: found.length }),
      // a file handed in on two questions is one file
      many: kind === 'files' ? findings.sharedFiles : found.reduce((sum, one) => sum + one.many, 0),
    }
  })

/** the kind that is open: the one the address names, or the first there is */
export const openKind = (
  place: Pick<ClaimsPlace, 'check'>,
  kinds: readonly { readonly kind: CheckKind }[],
): CheckKind => (kinds.some(({ kind }) => kind === place.check) ? place.check! : kinds[0]!.kind)
