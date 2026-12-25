import { type ReactNode, useState } from 'react'
import { ContentsAway, ContentsGroup, ContentsLine, ContentsPart } from '@qualy/ui/folio'
import { type Branch, pruned, questionsIn, type QuestionTree } from './question-tree.ts'

// The questions of a round in the contents of a page, each with how much of
// whatever the page is about it has: what waits for a reviewer, what was
// filed. Groups fold away and say what they come to.

export interface QuestionItem {
  readonly id: string
  readonly title: string
  readonly scoreGroupId: string
}

export interface QuestionLinesOf<Item> {
  readonly tree: QuestionTree<Item>
  /** the question that is open, if one is */
  readonly chosen: string | null
  /** what stands at the end of a question's line, and of the line over several of them */
  readonly figureOf: (item: Item) => ReactNode
  readonly sumOf: (items: readonly Item[]) => ReactNode
  /** there is nothing under it at the moment */
  readonly quietOf: (item: Item) => boolean
  /** a small mark or a word beside its name */
  readonly markOf?: (item: Item) => ReactNode
  /** what a folded group must not hide: one of its questions has a mark that matters */
  readonly foldedMark?: (items: readonly Item[]) => ReactNode
  /** the questions nobody comes for, put away at the end of their group under a word */
  readonly away?: { readonly name: string; readonly has: (item: Item) => boolean }
  readonly onOpen: (item: Item) => void
}

export function QuestionLines<Item extends QuestionItem>(of: QuestionLinesOf<Item>) {
  const { tree, sumOf, away } = of
  const under = (branch: Branch<Item>, depth: number): ReactNode => (
    <>
      {branch.items.map((item) => (
        <Line key={item.id} of={of} item={item} depth={depth} />
      ))}
      {branch.branches.map((child) => (
        <div key={child.id}>
          <ContentsPart name={child.name} depth={depth} figure={sumOf(questionsIn(child))} />
          {under(child, depth + 1)}
        </div>
      ))}
    </>
  )
  const isAway = (item: Item) => away?.has(item) === true
  return (
    <>
      {tree.loose
        .filter((item) => !isAway(item))
        .map((item) => (
          <Line key={item.id} of={of} item={item} depth={0} />
        ))}
      <Away of={of} items={tree.loose.filter(isAway)} />
      {tree.tops.map((top) => {
        const all = questionsIn(top)
        return (
          <Section key={top.id} of={of} name={top.name} items={all}>
            {under(
              pruned(top, (item) => !isAway(item)),
              0,
            )}
            <Away of={of} items={all.filter(isAway)} />
          </Section>
        )
      })}
    </>
  )
}

function Line<Item extends QuestionItem>({
  of,
  item,
  depth,
}: {
  of: QuestionLinesOf<Item>
  item: Item
  depth: number
}) {
  return (
    <ContentsLine
      id={item.id}
      name={item.title}
      depth={depth}
      chosen={item.id === of.chosen}
      quiet={of.quietOf(item)}
      figure={of.figureOf(item)}
      mark={of.markOf?.(item)}
      onPick={() => of.onOpen(item)}
    />
  )
}

function Section<Item extends QuestionItem>({
  of,
  name,
  items,
  children,
}: {
  of: QuestionLinesOf<Item>
  name: string
  items: readonly Item[]
  children: ReactNode
}) {
  const [open, setOpen] = useState(true)
  return (
    <ContentsGroup
      name={name}
      figure={of.sumOf(items)}
      mark={open ? undefined : of.foldedMark?.(items)}
      open={open}
      onToggle={() => setOpen(!open)}
    >
      {children}
    </ContentsGroup>
  )
}

/** what nobody comes for; the one that is open is never put away */
function Away<Item extends QuestionItem>({
  of,
  items,
}: {
  of: QuestionLinesOf<Item>
  items: readonly Item[]
}) {
  const holds = items.some((item) => item.id === of.chosen)
  const [open, setOpen] = useState(holds)
  if (items.length === 0 || of.away === undefined) return null
  const shown = open || holds
  return (
    <>
      <ContentsAway
        name={of.away.name}
        count={items.length}
        open={shown}
        onToggle={() => setOpen(!shown)}
      />
      {shown && items.map((item) => <Line key={item.id} of={of} item={item} depth={0} />)}
    </>
  )
}
