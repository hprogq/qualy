// What somebody changed about the stages of a round, told from what the
// database noted before and after (db/baseline/0001_state_changes.sql), like
// what they changed about its settings (batch/changes.ts).

/** a stage as it was noted, less the lists of what and whom it is open to */
export interface NotedStage {
  readonly order: number
  readonly name: string
  readonly description: string
  readonly entryNote: string
  /** when it was to begin, and when it did; null while neither is so */
  readonly planned: number | null
  readonly entered: number | null
  readonly opens: readonly string[]
  /** how many questions and how many people it is open to only; none is everything and everybody */
  readonly items: number
  readonly people: number
}

/** one stage before an act and after it; null where there was none */
export interface StageMove {
  readonly before: NotedStage | null
  readonly after: NotedStage | null
  /** the questions, or the people, are others: as many as before, perhaps */
  readonly itemsMoved: boolean
  readonly peopleMoved: boolean
}

/** one thing an act made different; the stage is named as it is called afterwards */
export type StageEdit =
  /** it was added, or taken away, with the time it was to begin at */
  | { readonly of: 'added' | 'removed'; readonly stage: string; readonly at: number | null }
  /** it began, and when it was to */
  | {
      readonly of: 'entered'
      readonly stage: string
      readonly at: number
      readonly due: number | null
    }
  | {
      readonly of: 'time'
      readonly stage: string
      readonly from: number | null
      readonly to: number | null
    }
  /** the stages that changed places, as they stand now */
  | { readonly of: 'order'; readonly stages: readonly string[] }
  | {
      readonly of: 'opens'
      readonly stage: string
      readonly opened: readonly string[]
      readonly closed: readonly string[]
    }
  /** what it is open to, by how many; none is everything, or everybody */
  | {
      readonly of: 'items' | 'people'
      readonly stage: string
      readonly from: number
      readonly to: number
    }
  | { readonly of: 'name'; readonly stage: string; readonly from: string }
  | {
      readonly of: 'entryNote'
      readonly stage: string
      readonly from: string
      readonly to: string
    }
  /** the words of a description are not repeated */
  | { readonly of: 'description'; readonly stage: string }

const byOrder = (a: NotedStage, b: NotedStage) => a.order - b.order

/** the stages that stand in another order than they did, if any do: one more or one less moves nobody */
const reordered = (moves: readonly StageMove[]): readonly string[] => {
  const both = moves.flatMap(({ before, after }) =>
    before === null || after === null ? [] : [{ before, after }],
  )
  const was = both.toSorted((a, b) => byOrder(a.before, b.before))
  const now = both.toSorted((a, b) => byOrder(a.after, b.after))
  const apart = now.map((one, index) => one !== was[index])
  return now.slice(apart.indexOf(true), apart.lastIndexOf(true) + 1).map(({ after }) => after.name)
}

const editsOfOne = ({ before, after, ...moved }: StageMove): readonly StageEdit[] => {
  if (after === null) {
    return before === null
      ? []
      : [{ of: 'removed', stage: before.name, at: before.entered ?? before.planned }]
  }
  const stage = after.name
  if (before === null) {
    return [
      { of: 'added', stage, at: after.planned },
      ...(after.entered === null
        ? []
        : [{ of: 'entered' as const, stage, at: after.entered, due: after.planned }]),
    ]
  }
  const edits: StageEdit[] = []
  if (before.entered === null && after.entered !== null) {
    edits.push({ of: 'entered', stage, at: after.entered, due: after.planned })
  }
  if (before.planned !== after.planned) {
    edits.push({ of: 'time', stage, from: before.planned, to: after.planned })
  }
  const opened = after.opens.filter((code) => !before.opens.includes(code))
  const closed = before.opens.filter((code) => !after.opens.includes(code))
  if (opened.length + closed.length > 0) edits.push({ of: 'opens', stage, opened, closed })
  if (moved.itemsMoved) edits.push({ of: 'items', stage, from: before.items, to: after.items })
  if (moved.peopleMoved) edits.push({ of: 'people', stage, from: before.people, to: after.people })
  if (before.name !== after.name) edits.push({ of: 'name', stage, from: before.name })
  if (before.description !== after.description) edits.push({ of: 'description', stage })
  if (before.entryNote !== after.entryNote) {
    edits.push({ of: 'entryNote', stage, from: before.entryNote, to: after.entryNote })
  }
  return edits
}

/** everything one act made different, stage by stage as they run */
export const stageEdits = (moves: readonly StageMove[]): readonly StageEdit[] => {
  const placed = moves.toSorted((a, b) =>
    byOrder((a.after ?? a.before) as NotedStage, (b.after ?? b.before) as NotedStage),
  )
  const stages = reordered(placed)
  return [
    ...(stages.length === 0 ? [] : [{ of: 'order' as const, stages }]),
    ...placed.flatMap(editsOfOne),
  ]
}
