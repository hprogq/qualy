import { Option, Schema as S } from 'effect'
import type { Prompt } from 'effect/ai'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { alwaysAsked } from '@qualy/plugin-llm/plugin'
import type { ObjectKind } from '@qualy/plugin-ui-registry/objects'
import { isText, render, text, type Text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import type { AbilityCatalog, AbilityTool, Outcome, Step, Target } from '../capability.ts'
import type {
  ChangeEntry,
  Cited,
  Current,
  Entry,
  LineEntry,
  Overview,
  StepEntry,
  Thing,
} from '../view.ts'
import type { Doing } from './along.ts'
import { shownAs } from './cards.ts'
import { changesIn, madeIn, stands, type ChangeRow, type Line } from './changes.ts'
import type { Message } from './db.ts'
import {
  type Came,
  begunWith,
  cameOf,
  cardNumberOf,
  decode,
  fileIn,
  gateOf,
  isAnswer,
  isCut,
  isReply,
  linksOf,
  saidOf,
  stoppedOf,
} from './log.ts'
import { isFiling, isPlatform, type FilingTool } from './tools.ts'
import { digestOf } from './digest.ts'
import { Looked, ReadLeaves, Searched } from './files/told.ts'
import { DECLINED, type Standing } from './transcript.ts'
import { summaryOf, type Work } from './work.ts'

// What a reader gets of a conversation (docs/architecture/assistant.md, 7.1).
//
// The messages are kept as a model needs them; this is the other reading of
// them. The words come from the declarations of today, in the language of the
// page that asks, so an old conversation follows both. Where a declaration no
// longer fits what was stored, there is a line that says something was done,
// and never one that shows what is stored.

const m = messageRefs<typeof M>(import.meta.url)

const Refusal = S.Struct({ error: S.String, details: S.optional(S.Unknown) })
const isRefusal = S.is(Refusal)

/**
 * The words for a call. A declaration that throws on what an earlier release
 * stored loses its own line and nobody else's.
 */
export const stepOf = (
  { parameters, result, say }: AbilityTool,
  params: unknown,
  came: Came | undefined,
  value: unknown,
): Step | undefined => {
  const given = S.decodeUnknownOption(parameters)(params)
  if (Option.isNone(given)) return undefined
  const outcome = (): Outcome<unknown> | undefined => {
    if (came === 'refused' && isRefusal(value))
      return { kind: 'refused', code: value.error, details: value.details ?? null }
    const decoded = came === 'done' ? S.decodeUnknownOption(result)(value) : Option.none()
    return Option.isSome(decoded) ? { kind: 'done', result: decoded.value } : undefined
  }
  try {
    return say(given.value, outcome())
  } catch {
    return undefined
  }
}

export interface Projection {
  readonly entries: readonly Entry[]
  readonly overview: Overview
  /** the words for what is under way */
  readonly running: Current | null
}

export const project = (input: {
  readonly rows: readonly Message[]
  readonly work: Work
  readonly catalog: AbilityCatalog
  /** the kinds of thing there are, by the plugins that own them */
  readonly kinds: ReadonlyMap<string, ObjectKind>
  /** how each ability stands for the reader, with the terms it has now */
  readonly standing: ReadonlyMap<string, Standing & { readonly conditions: string }>
  /** the message a permission is waited for on */
  readonly asked: string | null
  readonly running?: Doing | undefined
  /** the files that were sent and can still be opened */
  readonly there?: ReadonlySet<string>
  readonly locale: SupportedLocale
}): Projection => {
  const { rows, work, catalog, kinds, standing, asked, locale } = input
  const { there = new Set<string>() } = input
  const say = (words: Text) => render(words, { locale })
  /** what is known of a thing by now: its name, and what it is kept in */
  const known = new Map<string, Pick<Target, 'name' | 'within'>>()
  const keyOf = (type: string, id: string) => JSON.stringify([type, id])
  const learn = (type: string, id: string, { name, within }: Pick<Target, 'name' | 'within'>) => {
    const kept = within ?? known.get(keyOf(type, id))?.within
    known.set(keyOf(type, id), { name, within: kept })
    return kept
  }

  /** a thing, of which a part may only have come up earlier */
  const thing = (
    type: string | null | undefined,
    about: Partial<Target> | undefined,
  ): Thing | null => {
    if (!type || !about) return null
    const { id, version } = about
    const name = about.name || (id && known.get(keyOf(type, id))?.name)
    if (!name) return null
    const within = id ? learn(type, id, { name, within: about.within }) : about.within
    const kind = kinds.get(type)
    return {
      type,
      label: kind ? say(kind.label) : '',
      icon: kind?.icon ?? 'box',
      id: id ?? null,
      name,
      version: version && kind?.version ? say(kind.version(version)) : null,
      within: within ?? null,
    }
  }
  const operationOf = (row: Pick<ChangeRow, 'operation'>) => {
    for (const { code, operations } of catalog.abilities.values()) {
      const id = row.operation.startsWith(code + '.') ? row.operation.slice(code.length + 1) : ''
      if (Object.hasOwn(operations, id)) return operations[id]
    }
    return undefined
  }
  const nameOf = (row: Pick<ChangeRow, 'operation'>) =>
    say(operationOf(row)?.label ?? text(m.stepOther))
  /** its ability is still what it was when this was asked for */
  const holds = ({ ability, conditions }: ChangeRow) => {
    const now = standing.get(ability)
    return !!now?.usable && now.allowed && now.conditions === conditions
  }
  const changes = new Map(changesIn(rows).map((row) => [row.messageId, row]))
  /** what its card allowed goes on being allowed */
  const inForce = (row: ChangeRow) => (row.grant && !row.grant.revokedAt && holds(row)) || false
  const granting = new Set([...changes.values()].filter(inForce).map(({ number }) => number))

  const lineOf = (
    id: string,
    definition: AbilityTool | undefined,
    params: unknown,
    came: Came,
    value: unknown,
  ): StepEntry | null => {
    // it never got to run, and what it was sent is put right in the next step;
    // and that the reader themselves said no is a line of its own already
    if (came === 'corrected' || (isRefusal(value) && value.error === DECLINED)) return null
    const step = definition && stepOf(definition, params, came, value)
    const own = step?.outcome && say(step.outcome)
    const line = (state: StepEntry['state'], outcome: string | null): StepEntry => ({
      kind: 'step',
      id,
      state,
      label: say(step?.label ?? text(m.stepOther)),
      outcome,
      object: thing(definition?.object, step?.object),
      by: step?.by ?? null,
    })
    switch (came) {
      case 'done':
        return line('done', own ?? null)
      case 'unchanged':
        return line('done', say(text(m.stepUnchanged)))
      case 'refused':
        // What was submitted and sent back is put right before anybody sees it.
        // Of what could not be looked up there is a line where its ability has
        // words for how it came out: that it did not work tells nobody anything.
        return own && definition?.kind === 'read' ? line('failed', own) : null
      case 'too-large':
        return line('failed', say(text(m.stepTooLarge)))
      case 'unavailable':
        return line('refused', say(text(m.stepUnavailable)))
    }
  }

  /** what was done with a file, by its name: the pages that were read, or how often something stands in it */
  const filingLine = (
    id: string,
    name: FilingTool,
    came: Came,
    value: unknown,
  ): StepEntry | null => {
    if (came === 'corrected') return null
    const line = (
      label: Text,
      by: string | null,
      outcome: Text | null,
      state: StepEntry['state'],
    ) =>
      ({
        kind: 'step',
        id,
        state,
        label: say(label),
        outcome: outcome && say(outcome),
        object: null,
        by,
      }) satisfies StepEntry
    const LABEL = {
      read_file: text(m.readFile),
      search_file: text(m.searchFile),
      look_at_page: text(m.lookAtFile),
    } as const satisfies Record<FilingTool, Text>
    if (came !== 'done') return line(LABEL[name], null, text(m.fileUnread), 'failed')
    const read = S.decodeUnknownOption(ReadLeaves)(value)
    if (name === 'read_file' && Option.isSome(read)) {
      const { pages } = read.value
      const [from, to] = [pages[0]?.page ?? 1, pages.at(-1)?.page ?? 1]
      return line(
        LABEL[name],
        read.value.name,
        // one that is a single stretch was read whole, and has no page to name
        read.value.unit === 'part'
          ? read.value.of === 1
            ? null
            : text(m.filePart, { from, to })
          : from === to
            ? text(m.filePage, { page: from })
            : text(m.filePages, { from, to }),
        'done',
      )
    }
    const found = S.decodeUnknownOption(Searched)(value)
    if (name === 'search_file' && Option.isSome(found))
      return line(
        LABEL[name],
        found.value.name,
        text(m.fileFound, { count: found.value.found.length }),
        'done',
      )
    const looked = S.decodeUnknownOption(Looked)(value)
    if (name === 'look_at_page' && Option.isSome(looked))
      return line(
        LABEL[name],
        looked.value.name,
        text(m.filePage, { page: looked.value.page }),
        'done',
      )
    return line(LABEL[name], null, null, 'done')
  }

  /** a thing a change is about, which has a name whatever else is known of it */
  const about = ({ object }: Line): Thing =>
    thing(object.type, object) ?? {
      type: object.type,
      label: '',
      icon: 'box',
      id: null,
      name: object.name,
      version: null,
      within: null,
    }
  const cardOf = (row: ChangeRow, params: unknown): ChangeEntry => {
    const found = catalog.tools.get(row.tool)?.definition
    const tool = found?.kind === 'operation' ? found : undefined
    const operation = operationOf(row)
    const status = row.status === 'pending' && !holds(row) ? 'expired' : row.status
    const kept = row.lines.map(({ card }) =>
      tool ? Option.getOrUndefined(S.decodeUnknownOption(tool.card)(card)) : undefined,
    )
    // one that no longer fits its component is not drawn beside others that do
    const drawn = kept.every((card) => card !== undefined) ? tool?.component : undefined
    const { reason } = row
    const refusal = reason && { error: reason.code, details: reason.details }
    /** the words for how one of them came out, or all of it */
    const outcome = (came: 'done' | 'refused', value: unknown) => {
      const words = tool && stepOf(tool, params, came, value)?.outcome
      return words ? say(words) : null
    }
    const several = row.lines.length > 1
    const stateOf = (line: Line, at: number): LineEntry['state'] => {
      const so = stands(status, line)
      if (so !== 'open') return so
      if (status === 'pending') return 'waiting'
      return status === 'failed' && (!several || reason?.line === at + 1) ? 'failed' : null
    }
    const [first, ...others] = row.lines.map((line, at): LineEntry => ({
      object: about(line),
      card: drawn ? line.card : null,
      facts: (kept[at] === undefined ? [] : (tool?.facts?.(kept[at]) ?? [])).map(
        ({ label, value }) => ({
          label: say(label),
          value: isText(value) ? say(value) : String(value),
        }),
      ),
      outcome: !several
        ? null
        : stateOf(line, at) === 'done'
          ? outcome('done', line.result)
          : stateOf(line, at) === 'failed'
            ? outcome('refused', refusal)
            : null,
      state: stateOf(line, at),
      detail: (line.detail ?? (several ? undefined : row.detail)) !== undefined,
    }))
    return {
      kind: 'change',
      id: row.messageId,
      change: row.number,
      status,
      operation: nameOf(row),
      lines: [first!, ...others],
      apart: tool?.each !== undefined,
      words: operation?.words
        ? {
            allow: row.lines.map((_, at) => say(operation.words!.allow(at + 1))),
            decline: say(operation.words.decline),
            done: say(operation.words.done),
            left: say(operation.words.left),
          }
        : null,
      note: row.note,
      undo: operation?.undo ? say(operation.undo) : null,
      affects: operation?.reach === 'shared' ? say(operation.affects ?? text(m.cardShared)) : null,
      choices:
        status !== 'pending' || !operation || alwaysAsked(operation)
          ? []
          : several || row.lines[0].object.id === undefined
            ? ['operation']
            : ['object', 'operation'],
      component: drawn ?? null,
      by: row.decision?.by ?? null,
      under:
        row.decision?.grant !== undefined && granting.has(row.decision.grant)
          ? row.decision.grant
          : null,
      grant: row.grant && granting.has(row.number) ? row.grant.scope : null,
      outcome:
        status === 'done' && !several
          ? outcome('done', row.lines[0].result)
          : status === 'failed' && !(several && reason?.line)
            ? outcome('refused', refusal)
            : null,
    }
  }

  const entries: Entry[] = []
  /** what was found so far that a reply can name, by its name */
  const found = new Map<string, Cited>()
  const remember = (definition: AbilityTool | undefined, came: Came, value: unknown) => {
    if (came !== 'done' || definition?.kind !== 'read' || !definition.cites) return
    const result = S.decodeUnknownOption(definition.result)(value)
    if (Option.isNone(result)) return
    for (const { name, text, object } of definition.cites(result.value))
      if (name !== '') found.set(name, { name, text, object: thing(object?.type, object) })
  }
  /** what there is to see of what a read found; of an ability that is shut there is nothing */
  const shownOf = (row: Message, definition: AbilityTool | undefined, value: unknown) => {
    const number = cardNumberOf(row)
    if (number === undefined || definition?.kind !== 'read') return undefined
    if (!standing.get(definition.ability)?.usable) return undefined
    const result = S.decodeUnknownOption(definition.result)(value)
    const card = Option.isSome(result) ? definition.card?.(result.value) : undefined
    return card && shownAs(number, card, locale)
  }
  /** the ones a text names; where one name begins with another, only the longer one is meant */
  const citedIn = (text: string): readonly Cited[] => {
    let rest = text
    return [...found.values()]
      .toSorted((a, b) => b.name.length - a.name.length)
      .filter(({ name }) => {
        if (!rest.includes(name)) return false
        rest = rest.replaceAll(name, '\u0000')
        return true
      })
  }
  /** the calls of the reply that is being answered */
  let calls = new Map<string, Prompt.ToolCallPart>()
  for (const row of rows) {
    const { id, role } = row
    const gate = gateOf(row)
    if (gate) {
      const ability = catalog.abilities.get(gate.requiresCapability)
      entries.push({
        kind: 'permission',
        id,
        name: ability ? say(ability.name) : gate.name,
        decision: id === asked ? null : (gate.decision ?? 'unavailable'),
      })
      continue
    }
    if (digestOf(row)) {
      entries.push({ kind: 'digested', id })
      continue
    }
    const stopped = stoppedOf(row)
    if (stopped) {
      entries.push({
        kind: 'step',
        id,
        state: 'stopped',
        label: say(stopped.step.label),
        outcome: say(text(m.stepStopped)),
        object: thing(stopped.type, stopped.step.object),
        by: stopped.step.by ?? null,
      })
      continue
    }
    if (role === 'user') {
      const { text: typed, attachments = [], page, references = [] } = saidOf(row)
      const { object, within, proposed } = page ?? {}
      if (within?.name) learn(within.type, within.id, { name: within.name })
      if (object) {
        const kept = object.within ?? within
        learn(object.type, object.id, {
          name: object.name,
          within: kept && { type: kept.type, id: kept.id },
        })
      }
      for (const one of references) learn(one.type, one.id, one)
      const at = page && {
        icon: kinds.get((object ?? proposed)?.type ?? '')?.icon ?? page.icon ?? 'file-text',
        name: (object ?? proposed)?.name ?? page.title ?? '',
      }
      entries.push({
        kind: 'user',
        id,
        text: typed,
        files: attachments.map((one, at) => {
          if (typeof one === 'string') return { name: one, icon: null, object: null, kept: null }
          if ('file' in one) {
            const { name, size, attachmentId, unit, total } = one
            return {
              name,
              icon: null,
              object: null,
              kept: {
                id: there.has(attachmentId) ? attachmentId : null,
                size,
                pages: unit === 'page' ? total : null,
              },
            }
          }
          const { name, cite, icon, object } = one
          const about = thing(object?.type, object)
          // a reply may name it as it was called for the model, and it can be read there
          found.set(cite, { name: cite, text: fileIn(row, at)?.text ?? '', object: about })
          return { name, icon, object: about, kept: null }
        }),
        on: references.length
          ? references.map(({ type, name, position }) => ({
              icon: kinds.get(type)?.icon ?? 'file-text',
              name: position ? say(text(m.placed, { name, position })) : name,
            }))
          : at?.name
            ? [at]
            : [],
      })
      continue
    }
    // what the platform said in the model's place was news to the model only
    if (role === 'assistant' && !isReply(row) && !isCut(row)) continue
    for (const [index, message] of decode(row.parts).content.entries()) {
      if (message.role === 'assistant') {
        calls = new Map(
          message.content.flatMap((part) => (part.type === 'tool-call' ? [[part.id, part]] : [])),
        )
        for (const [at, part] of message.content.entries())
          if (part.type === 'text' && part.text.trim())
            entries.push({
              kind: 'text',
              id: `${id}:${index}:${at}`,
              text: part.text,
              cites: citedIn(part.text),
              links: Object.entries(linksOf(row)).map(([address, { page, params, object }]) => ({
                address,
                page,
                params,
                object: object ?? null,
              })),
            })
        continue
      }
      if (message.role !== 'tool') continue
      const pairs: { question: string; answer: string }[] = []
      for (const part of message.content) {
        if (part.type !== 'tool-result') continue
        const params = calls.get(part.id)?.params
        if (part.name === 'ask_user') {
          // set aside for a message of the reader's own, which says the rest
          if (part.isFailure || !isAnswer(part.result)) continue
          const { choice, note } = part.result
          const question = (params as { question?: unknown } | undefined)?.question
          pairs.push({
            question: String(question ?? ''),
            answer: [choice, note].filter(Boolean).join('\n'),
          })
          continue
        }
        const change = changes.get(id)
        if (change) {
          entries.push(cardOf(change, params))
          continue
        }
        // one that cannot be read any more: nobody can say what came of it
        if (row.artifact?.['change']) continue
        if (isFiling(part.name)) {
          const line = filingLine(id, part.name, cameOf(row) ?? 'done', part.result)
          if (line) entries.push(line)
          continue
        }
        if (isPlatform(part.name)) continue
        const definition = catalog.tools.get(part.name)?.definition
        const came = cameOf(row) ?? (part.isFailure ? 'refused' : 'done')
        // of an ability that may not be used any more nothing is shown again
        if (definition && standing.get(definition.ability)?.usable)
          remember(definition, came, part.result)
        const line = lineOf(id, definition, params, came, part.result)
        const shows = shownOf(row, definition, part.result)
        if (line) entries.push({ ...line, ...(shows ? { shows } : {}) })
      }
      if (pairs.length) entries.push({ kind: 'answers', id, pairs })
    }
  }

  const all = [...changes.values()]
  const { goal, decisions, sources } = summaryOf(work, begunWith(rows), all)
  const came = [
    ...all.map(({ operation, note, ...change }) => ({
      operation,
      note,
      objects: madeIn(change),
    })),
  ]
  return {
    entries,
    overview: {
      goal,
      decisions,
      sources: sources.map(({ type, name, position }) => ({
        icon: kinds.get(type)?.icon ?? 'file-text',
        name: position ? say(text(m.placed, { name, position })) : name,
      })),
      results: came.flatMap((result) => {
        const [first, ...others] = result.objects.flatMap((one) => thing(one.type, one) ?? [])
        return first
          ? [{ operation: nameOf(result), objects: [first, ...others], note: result.note ?? '' }]
          : []
      }),
      grants: all.flatMap((row) =>
        row.grant && granting.has(row.number)
          ? [
              {
                change: row.number,
                operation: nameOf(row),
                object: row.grant.scope === 'object' ? row.lines[0].object.name : null,
              },
            ]
          : [],
      ),
    },
    running: input.running
      ? {
          label: say(input.running.step.doing),
          object: thing(input.running.type, input.running.step.object),
          by: input.running.step.by ?? null,
          operation: input.running.operation ? say(input.running.operation.label) : null,
          component: input.running.operation?.component ?? null,
          icon: (input.running.type && kinds.get(input.running.type)?.icon) || 'box',
          names: [...input.running.names],
          text: input.running.text,
          written: input.running.written,
        }
      : null,
  }
}
