import { Prompt } from 'effect/ai'
import { artifactOf, digestOf, type Change, type Line } from '../../src/server/changes.ts'
import type { Message } from '../../src/server/db.ts'
import { encode, resultPart, toolMessage } from '../../src/server/log.ts'

export interface Row {
  readonly says: Prompt.Prompt
  readonly turn?: string
  readonly status?: string | null
  readonly artifact?: Record<string, unknown> | null
}
/** a conversation written down by hand, as its table holds it */
export const written = (...messages: readonly Row[]): Message[] =>
  messages.map(({ says, turn = 'turn-1', status = null, artifact = null }, index) => ({
    id: `m-${index + 1}`,
    sequence: index + 1,
    turnId: turn,
    role: says.content[0]?.role ?? 'assistant',
    parts: { ...encode(says) },
    artifact,
    status,
  }))

export const asks = (text: string) => Prompt.make(text)
export const writes = (text: string) => Prompt.make([{ role: 'assistant', content: text }])
export const calls = (name: string, params: unknown, id = name) =>
  Prompt.fromMessages([
    Prompt.makeMessage('assistant', {
      content: [Prompt.makePart('tool-call', { id, name, params, providerExecuted: false })],
    }),
  ])
export const answers = (name: string, result: unknown, id = name, isFailure = false) =>
  toolMessage(resultPart({ id, name }, result, isFailure))

type Only = Partial<Omit<Change, 'lines'>> & Partial<Line> & { readonly lines?: Change['lines'] }
/** a change of a booking, as it was submitted; or of whatever lines are given */
export const change = ({ object, card, result, lines, ...more }: Only = {}): Change => {
  const only: Line = {
    object: object ?? { type: 'booking', id: 'b-1', name: '二楼小会议室', version: '1' },
    card: card ?? { from: '周四', to: '周五' },
    ...(result === undefined ? {} : { result }),
  }
  const seen = { lines: lines ?? ([only] as const), detail: more.detail }
  return {
    operation: 'rooms.booking.move',
    tool: 'move_booking',
    callId: 'move_booking',
    note: '改到周五',
    digest: digestOf(seen),
    lines: seen.lines,
    ...more,
  }
}
export const kept = (overrides: Only = {}, conditions = 'today') =>
  artifactOf(change(overrides), 'rooms.booking', conditions) as Record<string, unknown>
