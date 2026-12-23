import * as stylex from '@stylexjs/stylex'
import { Markdown } from '@qualy/ui/markdown'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import type { Work, message } from '../api.ts'
import { Card } from './Card.tsx'
import { Sent, attachedTo, type Attached } from './Files.tsx'
import { StepLine, type Named, type Step } from './Steps.tsx'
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
})

export type Message = typeof message.Type
export function stepText(step?: { tool: string; subject: string; count: number } | null) {
  if (!step) return m.sending()
  const { subject, count } = step
  switch (step.tool) {
    case 'search_formulas':
      return subject ? m.searchFor({ subject }) : m.search()
    case 'read_formula':
      return subject ? m.readName({ subject }) : m.read()
    case 'trial_formula':
      return count ? m.tryCount({ count }) : m.trial()
    case 'create_formula_draft':
      return subject ? m.createName({ subject }) : m.create()
    case 'propose_formula_change':
      return subject ? m.changeName({ subject }) : m.propose()
    default:
      return m.sending()
  }
}
type Part = {
  type: string
  id?: string
  text?: string
  name?: string
  params?: unknown
  result?: unknown
  isFailure?: boolean
}
// A message's parts, whichever way the prompt encoding wrote them: what the
// reader typed is stored as one string, everything else as a list of parts.
const partsOf = (item: Message): Part[] =>
  (item.parts as { content: { content: string | Part[] }[] }).content.flatMap((x) =>
    typeof x.content === 'string' ? [{ type: 'text', text: x.content }] : x.content,
  )
const record = (v: unknown) =>
  v !== null && typeof v === 'object' ? (v as Record<string, unknown>) : {}
const words = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
// the assistant's notes to itself, which the work record already keeps
const unseen = new Set(['set_goal', 'record_decision'])

function failure(value: Record<string, unknown>, ran: boolean) {
  if (value.error === 'tests-failed' && Array.isArray(value.details))
    return m.stepFailing({
      count: value.details.filter((r) => record(r).passed !== true).length,
    })
  if (value.error === 'stale') return m.stale()
  return ran ? m.stepNotRun() : m.stepFailed()
}
const named = (type: string, name: string, id?: string): Named | null =>
  name ? { type, name, id } : null

// One line for one call, in the reader's words: what was done to what, and
// how it came out. A call this panel has no words for is still a step.
function describe(
  call: Part,
  result: Part,
  object: Named | null,
  awaited: boolean,
  about?: string,
): Step | null {
  const params = record(call.params)
  const value = record(result.result)
  const failed = !!result.isFailure
  // the reader's own refusal of the ability, which has a line already
  if (value.error === 'user-declined-capability') return null
  const closed = value.error === 'capability-unavailable'
  const tests = Array.isArray(params.tests) ? params.tests.length : 0
  const came = (outcome: string | null, wrong = m.stepFailed()) => ({
    outcome: closed ? m.stepUnavailable() : failed ? wrong : outcome,
    state: closed ? ('refused' as const) : failed ? ('failed' as const) : ('done' as const),
  })
  switch (call.name) {
    case 'search_formulas': {
      const query = words(params.query)
      const total =
        typeof value.total === 'number'
          ? value.total
          : Array.isArray(value.items)
            ? value.items.length
            : 0
      return {
        label: query ? m.stepSearch({ subject: query }) : m.stepBrowse(),
        ...came(total ? m.stepFound({ count: total }) : m.stepNone()),
      }
    }
    case 'read_formula': {
      const read = object ?? named('formula', words(value.name), about)
      return { label: read ? m.stepRead() : m.stepReadAny(), object: read, ...came(null) }
    }
    case 'trial_formula':
      return {
        label: m.stepTrial({ count: tests }),
        ...came(m.stepPassed(), failure(value, true)),
      }
    case 'create_formula_draft': {
      const made = object ?? named('formula', words(params.name))
      // held until the reader says yes or no; a request that lapsed made nothing
      if (value.error === 'creation-not-authorized')
        return {
          label: m.stepCreate(),
          object: made,
          outcome: awaited ? m.stepAwaiting() : m.stepNotCreated(),
          state: awaited ? 'waiting' : 'refused',
        }
      // a second draft asked for in the same breath, refused before it ran
      if (value.error === 'one-proposal-at-a-time') return null
      // the reader said no: what they chose, not a failure
      if (value.error === 'user-declined-creation')
        return {
          label: m.stepCreate(),
          object: made,
          outcome: m.stepDeclined(),
          state: 'refused',
        }
      return { label: m.stepCreate(), object: made, ...came(null, failure(value, true)) }
    }
    case 'propose_formula_change':
      return { label: m.stepPropose(), object, ...came(null, failure(value, true)) }
    default:
      return { label: m.stepOther(), object, ...came(null) }
  }
}

// The step under way, or the one that was when the reader stopped it.
type Current = { tool: string; subject: string; count: number; object?: Named | null | undefined }
export function under(step: Current | null | undefined, stopped: boolean): Step {
  const { object = null, subject = '', count = 0 } = step ?? {}
  const label = (() => {
    switch (step?.tool) {
      case 'search_formulas':
        return stopped ? (subject ? m.stepSearch({ subject }) : m.stepBrowse()) : stepText(step)
      case 'read_formula':
        return object
          ? stopped
            ? m.stepRead()
            : m.reading()
          : stopped
            ? m.stepReadAny()
            : m.read()
      case 'trial_formula':
        return stopped ? m.stepTrial({ count }) : stepText(step)
      case 'create_formula_draft':
        return stopped ? m.stepCreate() : m.create()
      case 'propose_formula_change':
        return stopped ? m.stepPropose() : m.propose()
      default:
        return stopped ? m.stepOther() : m.sending()
    }
  })()
  return { label, object, outcome: stopped ? m.stepStopped() : null, state: 'refused' }
}

/** the reader's word on an ability, kept in the conversation where it was given */
const Gate = (artifact: unknown): { name: string; decision: unknown } | null => {
  const value = record(artifact)
  return typeof value.capability === 'string' && 'decision' in value
    ? { name: words(value.name), decision: value.decision }
    : null
}

export type Pair = { question: string; answer: string }
type Entry =
  | { kind: 'user'; key: string; text: string; attachments: readonly Attached[] }
  | { kind: 'text'; key: string; text: string }
  | { kind: 'steps'; key: string; steps: (Step & { times: number })[] }
  | { kind: 'asked'; key: string; pairs: Pair[] }
  | { kind: 'card'; key: string; item: Message }

// The conversation as the reader follows it. A question and the answer it
// got are one entry, since the answer alone reads as something the reader
// never wrote; a run of calls is one block, and the same call coming out
// the same way again is counted rather than repeated.
function entries(messages: readonly Message[], work: Work, awaited?: string): Entry[] {
  const results = new Map<string, Part>()
  const holder = new Map<string, Message>()
  for (const item of messages)
    for (const part of partsOf(item))
      if (part.type === 'tool-result' && part.id) {
        results.set(part.id, part)
        holder.set(part.id, item)
      }
  const out: Entry[] = []
  // the same step coming out the same way again is counted, not repeated
  const took = (key: string, step: Step) => {
    const last = out.at(-1)
    if (last?.kind !== 'steps') {
      out.push({ kind: 'steps', key, steps: [{ ...step, times: 1 }] })
      return
    }
    const before = last.steps.at(-1)!
    if (
      before.label === step.label &&
      before.object?.name === step.object?.name &&
      before.outcome === step.outcome &&
      before.state === step.state
    )
      before.times++
    else last.steps.push({ ...step, times: 1 })
  }
  for (const item of messages) {
    const gate = Gate(item.artifact)
    if (gate) {
      // still asked: the card below asks it
      if (item.id === awaited) continue
      const { name, decision } = gate
      took(item.id, {
        label:
          decision === 'allow'
            ? m.gateAllowed({ name })
            : decision === 'decline'
              ? m.gateDeclined({ name })
              : m.gateUnavailable({ name }),
        outcome: null,
        state: decision === 'allow' ? 'done' : 'refused',
      })
      continue
    }
    if (item.role === 'user') {
      const display = item.artifact as { text: string; attachments?: readonly string[] } | null
      const typed = partsOf(item)
        .map((p) => (p.type === 'text' ? (p.text ?? '') : ''))
        .join('')
      out.push({
        kind: 'user',
        key: item.id,
        text: display?.text ?? typed,
        attachments: attachedTo(display?.attachments ?? [], typed),
      })
      continue
    }
    partsOf(item).forEach((part, i) => {
      const key = `${item.id}:${i}`
      const last = out.at(-1)
      if (part.type === 'text' && part.text?.trim()) {
        out.push({ kind: 'text', key, text: part.text })
        return
      }
      if (part.type !== 'tool-call' || !part.id || unseen.has(part.name ?? '')) return
      const result = results.get(part.id)
      if (!result) return
      if (part.name === 'ask_user') {
        if (result.isFailure) return
        const value = record(result.result)
        // set aside for a message of the reader's own, which says the rest
        if (value.skipped === true) return
        const pair = {
          question: words(record(part.params).question),
          answer: [words(value.choice), words(value.note)].filter(Boolean).join('\n'),
        }
        if (last?.kind === 'asked') last.pairs.push(pair)
        else out.push({ kind: 'asked', key, pairs: [pair] })
        return
      }
      const held = holder.get(part.id)!
      // which one it was: what the step made or changed, or what it was given
      const made = work.progress.find((p) => p.messageId === held.id)?.object?.id
      const given = record(part.params).functionId
      const about = made ?? (typeof given === 'string' ? given : undefined)
      const step = describe(
        part,
        result,
        held.object ? { ...held.object, id: about } : null,
        held.id === awaited,
        about,
      )
      if (step) took(key, step)
    })
    if (work.progress.some((p) => p.messageId === item.id))
      out.push({ kind: 'card', key: `${item.id}:card`, item })
  }
  return out
}

export function Asked({ pairs }: { pairs: readonly Pair[] }) {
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

export function Timeline({
  messages,
  work,
  awaited,
  review,
}: {
  messages: readonly Message[]
  work: Work
  /** the message holding a draft until the reader says yes or no */
  awaited?: string | undefined
  review: (id: string) => void
}) {
  return entries(messages, work, awaited).map((entry) => {
    switch (entry.kind) {
      case 'user':
        return <Sent key={entry.key} text={entry.text} attachments={entry.attachments} />
      case 'text':
        return (
          <Markdown key={entry.key} xstyle={s.text}>
            {entry.text}
          </Markdown>
        )
      case 'asked':
        return <Asked key={entry.key} pairs={entry.pairs} />
      case 'steps':
        return (
          <div key={entry.key} {...stylex.props(shared.steps)}>
            {entry.steps.map((step, i) => (
              <StepLine key={i} step={step} times={step.times} />
            ))}
          </div>
        )
      case 'card':
        return <Card key={entry.key} item={entry.item} work={work} review={review} />
    }
  })
}
