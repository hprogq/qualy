import type { ReactNode, RefObject } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import type { ChangeEntry, Entry } from '../view.ts'
import { Reply } from './Reply.tsx'
import { Asked, Sent } from './Said.tsx'
import { shared } from './shared.styles.ts'
import { StepList, type Line } from './Steps.tsx'

const s = stylex.create({
  // between what stands above and what goes on from it
  digested: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    margin: 0,
    fontSize: 12.5,
    lineHeight: '18px',
    color: t.mutedForeground,
    whiteSpace: 'nowrap',
    '::before': { content: '""', height: 1, flexGrow: 1, backgroundColor: t.border },
    '::after': { content: '""', height: 1, flexGrow: 1, backgroundColor: t.border },
  },
})

const GATES = {
  allow: m.gateAllowed,
  decline: m.gateDeclined,
  skipped: m.gateSkipped,
  unavailable: m.gateUnavailable,
}
/** what is one line among others: a step, or the reader's word on an ability */
const lineOf = (entry: Entry): Line | undefined => {
  if (entry.kind === 'step') return entry
  if (entry.kind !== 'permission' || entry.decision === null) return undefined
  const { decision, name } = entry
  return {
    state: decision === 'allow' ? 'done' : 'refused',
    label: GATES[decision]({ name }),
    outcome: null,
    object: null,
    by: null,
  }
}
const same = (a: Line, b: Line) =>
  a.state === b.state &&
  a.label === b.label &&
  a.outcome === b.outcome &&
  a.by === b.by &&
  a.object?.type === b.object?.type &&
  a.object?.id === b.object?.id &&
  a.object?.name === b.object?.name

type Block =
  | {
      readonly kind: 'steps'
      readonly id: string
      readonly lines: { id: string; step: Line; times: number }[]
    }
  | Exclude<Entry, { kind: 'step' }>

// The conversation as the reader follows it. A run of steps is one block, and
// the same one coming out the same way again is counted, not repeated.
const blocksOf = (entries: readonly Entry[]): readonly Block[] => {
  const blocks: Block[] = []
  for (const entry of entries) {
    const step = lineOf(entry)
    if (!step) {
      if (entry.kind !== 'step') blocks.push(entry)
      continue
    }
    const last = blocks.at(-1)
    const line = { id: entry.id, step, times: 1 }
    if (last?.kind !== 'steps') {
      blocks.push({ kind: 'steps', id: entry.id, lines: [line] })
      continue
    }
    const before = last.lines.at(-1)!
    if (same(before.step, step)) before.times++
    else last.lines.push(line)
  }
  return blocks
}

export function Timeline({
  entries,
  going,
  isFresh,
  seen,
  doing,
  permission,
  change,
  onFile,
}: {
  entries: readonly Entry[]
  /** the assistant is at work, and the last of it may not be all of it */
  going: boolean
  /** it came while the reader looked on, and comes into view as something new */
  isFresh: (id: string) => boolean
  /** how much of a reply was read while it was written, if it was */
  seen: (text: string) => number | undefined
  /** the words that last said what was going on, which the line that comes of it goes on from */
  doing: RefObject<string>
  /** asks the reader about an ability, at the place it came up */
  permission: ReactNode
  change: (entry: ChangeEntry) => ReactNode
  /** saves a file the reader sent, by the message it came with and its place there */
  onFile: (message: string, index: number) => void
}) {
  const blocks = blocksOf(entries)
  return blocks.map((block, at) => {
    const comes = isFresh(block.id) && shared.sharp
    switch (block.kind) {
      case 'user':
        return (
          <Sent
            key={block.id}
            text={block.text}
            files={block.files}
            on={block.on}
            onFile={(index) => onFile(block.id, index)}
          />
        )
      case 'text':
        return (
          <Reply
            key={block.id}
            text={block.text}
            cites={block.cites}
            links={block.links}
            from={isFresh(block.id) ? seen(block.text) : undefined}
          />
        )
      case 'answers':
        return <Asked key={block.id} pairs={block.pairs} />
      case 'steps':
        return (
          <StepList
            key={block.id}
            lines={block.lines}
            doing={doing}
            going={going && at === blocks.length - 1}
            fresh={(line) => isFresh(block.lines[line]!.id)}
          />
        )
      case 'digested':
        return (
          <p key={block.id} data-testid="assistant-digested" {...stylex.props(s.digested, comes)}>
            {m.digested()}
          </p>
        )
      case 'permission':
        return (
          <div key={block.id} {...stylex.props(comes)}>
            {permission}
          </div>
        )
      case 'change':
        return (
          <div key={block.id} {...stylex.props(comes)}>
            {change(block)}
          </div>
        )
    }
  })
}
