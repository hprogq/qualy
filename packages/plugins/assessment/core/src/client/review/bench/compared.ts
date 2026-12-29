import type { EvidenceFieldSpec } from '../../entry/evidence-spec.ts'
import { answerOf, displayValueOf, fieldsOf } from '../../entry/model.ts'
import * as m from '#messages'

// Two claims of one person laid side by side: what each of them says under a
// name, line by line, and where they say the same in words of somebody's own.

export interface Filing {
  readonly formConfig: unknown
  readonly payload: unknown
}

export interface ComparedLine {
  readonly name: string
  /** what each of them says; empty where it was left blank */
  readonly mine: string
  readonly theirs: string
  /** the same in both, and nothing two different things have in common by chance */
  readonly same: boolean
}

export interface Said {
  readonly name: string
  readonly says: string
}

export interface Comparison {
  /** what both were asked, in the order of the judged one's form */
  readonly both: readonly ComparedLine[]
  /** and what only one of them was, where it was answered */
  readonly mine: readonly Said[]
  readonly theirs: readonly Said[]
}

/** a level, a place, a yes or a figure is the same in many claims; a name and a day are not */
const TELLING: ReadonlySet<EvidenceFieldSpec['type']> = new Set(['text', 'date'])
/** and a word or two is */
const LEAST = 4

const plain = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{S}\s]/gu, '')

const saysIn = ({ payload }: Filing, field: EvidenceFieldSpec): string =>
  displayValueOf(field, answerOf((payload ?? {}) as Record<string, unknown>, field.key), {
    yes: m.recognition_yes(),
    no: m.recognition_no(),
  })

const alike = (a: EvidenceFieldSpec, b: EvidenceFieldSpec) =>
  a.label === b.label || (a.id !== undefined && a.id === b.id)

export const comparedOf = (mine: Filing, theirs: Filing): Comparison => {
  const asked = (filing: Filing) =>
    fieldsOf(filing.formConfig).filter(({ type }) => type !== 'attachment')
  const twins = new Map<EvidenceFieldSpec, EvidenceFieldSpec>()
  const left = new Set(asked(theirs))
  for (const field of asked(mine)) {
    const twin = [...left].find((one) => alike(field, one))
    if (twin === undefined) continue
    twins.set(field, twin)
    left.delete(twin)
  }
  const answered = (filing: Filing, fields: readonly EvidenceFieldSpec[]): readonly Said[] =>
    fields.flatMap((field) => {
      const says = saysIn(filing, field)
      return says === '' ? [] : [{ name: field.label, says }]
    })
  return {
    both: [...twins].flatMap(([field, twin]): ComparedLine[] => {
      const [says, said] = [saysIn(mine, field), saysIn(theirs, twin)]
      if (says === '' && said === '') return []
      const same =
        TELLING.has(field.type) && plain(says).length >= LEAST && plain(says) === plain(said)
      return [{ name: field.label, mine: says, theirs: said, same }]
    }),
    mine: answered(
      mine,
      asked(mine).filter((field) => !twins.has(field)),
    ),
    theirs: answered(theirs, [...left]),
  }
}
