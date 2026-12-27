import type { Part, PartTone } from '@qualy/web-table/part-bar'
import { partsShown } from '@qualy/web-table/parts'
import { Mark } from './Mark.tsx'
import type { MarkKind } from './reads.ts'
import type { StaffTab } from './reads.ts'
import type { StaffGo } from './use-staff-go.ts'
import type { Staff } from './use-staff.ts'
import { DUTY_WORD, MADE_WORD, STATE_WORD, TAB_WORD, TEMPORARY_WORD } from './words.ts'

// What stands over the open list: how everybody on it stands, each way with
// how many, and what the other lists have.

export interface HeadParts {
  readonly parts: readonly Part[]
  readonly chosen: readonly string[]
  readonly onToggle: (key: string) => void
}

type Told = readonly (Omit<Part, 'name'> & { readonly name: () => string })[]
/** the ways that are taken by somebody, or are asked for */
const drawn = (told: Told, chosen: readonly string[]): readonly Part[] =>
  partsShown(told, chosen).map(({ name, ...part }) => ({ ...part, name: name() }))

const STATES = [
  { key: 'offered', tone: 'settled', mark: 'offered' },
  { key: 'off', tone: 'due', mark: 'off' },
  { key: 'temporary', tone: 'ink', mark: 'temporary' },
  { key: 'refused', tone: 'past', mark: 'refused' },
  { key: 'same', tone: 'faint', mark: 'held' },
] as const satisfies readonly { key: string; tone: PartTone; mark: MarkKind }[]

const MADE = [
  { key: 'pending', tone: 'due' },
  { key: 'refused', tone: 'past' },
  { key: 'accepted', tone: 'settled' },
  { key: 'read', tone: 'faint' },
] as const satisfies readonly { key: string; tone: PartTone }[]

const TEMPORARY = [
  { key: 'near', tone: 'due' },
  { key: 'standing', tone: 'settled' },
  { key: 'over', tone: 'past' },
] as const satisfies readonly { key: string; tone: PartTone }[]

const DUTIES = [
  { key: 'vacant', tone: 'due' },
  { key: 'ending', tone: 'soon' },
  { key: 'single', tone: 'past' },
  { key: 'staffed', tone: 'settled' },
] as const satisfies readonly { key: string; tone: PartTone }[]

export const headParts = (work: Staff, go: StaffGo): HeadParts | null => {
  const { place, people, changes, temporary, duties } = work
  /** one way at a time: pressed again it is let go of */
  const single = (chosen: string | null) => ({
    chosen: chosen === null ? [] : [chosen],
    onToggle: (key: string) => go.narrow({ state: chosen === key ? '' : key }),
  })
  switch (place.tab) {
    case 'people': {
      const counts = people.data?.counts.states
      if (counts === undefined) return null
      const way = single(place.state)
      return {
        ...way,
        parts: drawn(
          STATES.map(({ key, tone, mark }) => ({
            key,
            tone,
            mark: <Mark kind={mark} size={17} />,
            name: STATE_WORD[key],
            many: counts[key],
          })),
          way.chosen,
        ),
      }
    }
    case 'changes': {
      const counts = changes.data?.counts.states
      if (counts === undefined) return null
      // a list is always of one of these
      return {
        chosen: [place.made],
        onToggle: (key) => go.narrow({ made: key === 'pending' ? '' : key, kind: '', role: '' }),
        parts: drawn(
          MADE.map(({ key, tone }) => ({ key, tone, name: MADE_WORD[key], many: counts[key] })),
          [place.made],
        ),
      }
    }
    case 'temporary': {
      const counts = temporary.data?.states
      if (counts === undefined) return null
      const way = single(place.temporary)
      return {
        ...way,
        parts: drawn(
          TEMPORARY.map(({ key, tone }) => ({
            key,
            tone,
            name: TEMPORARY_WORD[key],
            many: counts[key],
          })),
          way.chosen,
        ),
      }
    }
    case 'duties': {
      const counts = duties.data?.standings
      if (counts === undefined) return null
      const way = single(place.standing)
      return {
        ...way,
        parts: drawn(
          DUTIES.map(({ key, tone }) => ({ key, tone, name: DUTY_WORD[key], many: counts[key] })),
          way.chosen,
        ),
      }
    }
    default:
      return null
  }
}

/** the lists there are, with how much waits on each */
export const tabsOf = ({
  contents,
  over,
}: Pick<Staff, 'contents' | 'over'>): readonly {
  value: StaffTab
  name: string
  count?: number
  due?: boolean
}[] => {
  const told = contents.data
  const tabs = [
    { value: 'people' as const, count: 0 },
    // what waits in a closed round waits for nobody
    { value: 'changes' as const, count: over ? 0 : (told?.pending ?? 0), due: true },
    { value: 'temporary' as const, count: told?.temporary ?? 0 },
    { value: 'duties' as const, count: over ? 0 : (told?.vacant ?? 0), due: true },
  ]
  return tabs.map(({ count, ...tab }) => ({
    ...tab,
    name: TAB_WORD[tab.value](),
    ...(count === 0 ? {} : { count }),
  }))
}
