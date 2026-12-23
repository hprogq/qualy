import { Fragment, type ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowRightIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Markdown } from '@qualy/ui/markdown'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import type { NamespacedId } from '@qualy/ui-contract'
import { PageLink, uncoverPage, useManifest } from '@qualy/web-runtime'
import * as m from '#messages'
import type { ChangeEntry, Entry } from '../view.ts'
import { Sent } from './Files.tsx'
import { StepLine, type Line } from './Steps.tsx'
import { shared } from './shared.styles.ts'

const s = stylex.create({
  text: { marginBlock: 12 },
  asked: {
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
    marginBlock: 12,
    paddingBlock: 10,
    paddingInline: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: t.border,
  },
  offer: { display: 'flex', marginBlock: 10 },
  offered: { maxWidth: '100%' },
  about: { fontWeight: 400, color: t.mutedForeground },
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
  }
}
const same = (a: Line, b: Line) =>
  a.state === b.state &&
  a.label === b.label &&
  a.outcome === b.outcome &&
  a.object?.type === b.object?.type &&
  a.object?.id === b.object?.id &&
  a.object?.name === b.object?.name

type Block =
  | { readonly kind: 'steps'; readonly id: string; readonly lines: { step: Line; times: number }[] }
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
    if (last?.kind !== 'steps') {
      blocks.push({ kind: 'steps', id: entry.id, lines: [{ step, times: 1 }] })
      continue
    }
    const before = last.lines.at(-1)!
    if (same(before.step, step)) before.times++
    else last.lines.push({ step, times: 1 })
  }
  return blocks
}

// each answer stands under the question it answers: alone it would read as
// something the reader never wrote
export function Asked({
  pairs,
}: {
  pairs: readonly { readonly question: string; readonly answer: string }[]
}) {
  return (
    <div
      data-testid="assistant-asked"
      role="group"
      aria-label={m.asked()}
      {...stylex.props(s.asked)}
    >
      {pairs.map((p, i) => (
        <div key={i} {...stylex.props(shared.pair)}>
          <span {...stylex.props(shared.question)}>{p.question}</span>
          <span {...stylex.props(shared.reply)}>{p.answer}</span>
        </div>
      ))}
    </div>
  )
}

/** a page the assistant leads to, by the name it has in this product */
function Offer({ entry }: { entry: Extract<Entry, { kind: 'page' }> }) {
  const page = useManifest().pages.find(({ id }) => id === entry.page)
  // only a page with a name is offered; one the reader may no longer open is not
  if (!page?.title) return null
  return (
    <div {...stylex.props(s.offer)}>
      <Button asChild size="sm" variant="outline" {...stylex.props(s.offered)}>
        <PageLink
          page={page.id as NamespacedId}
          params={entry.params}
          {...(page.object?.in === 'query' && entry.object?.id
            ? { search: { [page.object.param]: entry.object.id } }
            : {})}
          unavailable={null}
          onClick={uncoverPage}
        >
          <span {...stylex.props(shared.clip)}>{page.title}</span>
          {entry.object && <span {...stylex.props(shared.clip, s.about)}>{entry.object.name}</span>}
          <ArrowRightIcon size={14} aria-hidden />
        </PageLink>
      </Button>
    </div>
  )
}

export function Timeline({
  entries,
  permission,
  change,
  onFile,
}: {
  entries: readonly Entry[]
  /** asks the reader about an ability, at the place it came up */
  permission: ReactNode
  change: (entry: ChangeEntry) => ReactNode
  /** saves a file the reader sent, by the message it came with and its place there */
  onFile: (message: string, index: number) => void
}) {
  return blocksOf(entries).map((block) => {
    switch (block.kind) {
      case 'user':
        return (
          <Sent
            key={block.id}
            text={block.text}
            files={block.files}
            onFile={(index) => onFile(block.id, index)}
          />
        )
      case 'text':
        return (
          <Markdown key={block.id} xstyle={s.text}>
            {block.text}
          </Markdown>
        )
      case 'answers':
        return <Asked key={block.id} pairs={block.pairs} />
      case 'steps':
        return (
          <div key={block.id} {...stylex.props(shared.steps)}>
            {block.lines.map(({ step, times }, i) => (
              <StepLine key={i} step={step} times={times} />
            ))}
          </div>
        )
      case 'permission':
        return <Fragment key={block.id}>{permission}</Fragment>
      case 'change':
        return <Fragment key={block.id}>{change(block)}</Fragment>
      case 'page':
        return <Offer key={block.id} entry={block} />
    }
  })
}
