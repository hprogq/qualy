import { type ReactNode, useState } from 'react'
import { ContentsGroup, ContentsLine, ContentsPart } from '@qualy/ui/folio'
import { type Branch, questionsIn, type QuestionTree } from './question-tree.ts'

// The questions of a round in the contents of a page, each with how much of
// whatever the page is about it has: what waits for a reviewer, what was
// filed. Groups fold away and say what they come to.

export interface QuestionItem {
  readonly id: string
  readonly title: string
  readonly scoreGroupId: string
}

export function QuestionLines<Item extends QuestionItem>({
  tree,
  chosen,
  manyOf,
  figure,
  onOpen,
}: {
  tree: QuestionTree<Item>
  /** the question that is open, if one is */
  chosen: string | null
  manyOf: (item: Item) => number
  /** how a number is written at the end of a line */
  figure: (many: number) => ReactNode
  onOpen: (item: Item) => void
}) {
  const sum = (items: readonly Item[]) => items.reduce((all, item) => all + manyOf(item), 0)
  const line = (item: Item, depth: number) => (
    <ContentsLine
      key={item.id}
      id={item.id}
      name={item.title}
      depth={depth}
      chosen={item.id === chosen}
      quiet={manyOf(item) === 0}
      figure={figure(manyOf(item))}
      onPick={() => onOpen(item)}
    />
  )
  const under = (branch: Branch<Item>, depth: number): ReactNode => (
    <>
      {branch.items.map((item) => line(item, depth))}
      {branch.branches.map((child) => (
        <div key={child.id}>
          <ContentsPart name={child.name} depth={depth} figure={figure(sum(questionsIn(child)))} />
          {under(child, depth + 1)}
        </div>
      ))}
    </>
  )
  return (
    <>
      {tree.loose.map((item) => line(item, 0))}
      {tree.tops.map((top) => (
        <Section key={top.id} name={top.name} figure={figure(sum(questionsIn(top)))}>
          {under(top, 0)}
        </Section>
      ))}
    </>
  )
}

function Section({
  name,
  figure,
  children,
}: {
  name: string
  figure: ReactNode
  children: ReactNode
}) {
  const [open, setOpen] = useState(true)
  return (
    <ContentsGroup name={name} figure={figure} open={open} onToggle={() => setOpen(!open)}>
      {children}
    </ContentsGroup>
  )
}
