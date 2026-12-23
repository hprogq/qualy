/**
 * The language servers that are up, one to a conversation.
 *
 * A conversation is only a server kept warm: every question brings the whole
 * text, so one that was ended - for being idle, for making room, for hanging -
 * is simply started again by the next question. There are only ever so many,
 * and the one longest idle makes room.
 */

import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { LanguageAnswer } from '../../language.ts'
import type { LanguageConversation, LanguageServer } from '../../module.ts'
import type { AskRequest } from '../../protocol.ts'
import { logDefect } from '../defects.ts'
import type { JobProblem, JobTimings } from '../workers.ts'
import { answerFrom } from './questions.ts'
import { LanguageServerProcess } from './server.ts'

export interface ConversationLimits {
  /** servers at a time; one is somewhere around 50 MB */
  readonly servers: number
  readonly idleMs: number
}

const LIMITS: ConversationLimits = { servers: 6, idleMs: 2 * 60_000 }

interface Conversation {
  readonly key: string
  /** what it was opened for; asked about something else, it is opened again */
  readonly subject: string
  readonly is: LanguageConversation
  readonly server: LanguageServerProcess
  readonly workspace: string
  /** questions under way or in line */
  asked: number
  /** the last of them, which the next one waits for */
  last: Promise<unknown>
  lastUsed: number
  idle: NodeJS.Timeout | undefined
}

const problem = (kind: 'overrun' | 'lost' | 'broke' | 'busy' | 'closed'): JobProblem => ({ kind })

export class Conversations {
  readonly #directory: string
  readonly #limits: ConversationLimits
  readonly #open = new Map<string, Conversation>()
  /** servers told to go; each is there until it is known to be gone */
  readonly #ending = new Set<Promise<void>>()
  #servers = 0
  #closed = false

  constructor(directory: string, limits: Partial<ConversationLimits> = {}) {
    this.#directory = directory
    this.#limits = { ...LIMITS, ...limits }
  }

  /** answers one question; rejects with a `JobProblem` */
  async ask(
    request: AskRequest,
    server: LanguageServer,
    shared: string,
  ): Promise<{ readonly answer: LanguageAnswer; readonly timings: JobTimings }> {
    const askedAt = performance.now()
    const { plugin, conversation: key, text, question, deadlineMs } = request
    const one = await this.#conversationFor(request, server, shared)
    one.asked += 1
    clearTimeout(one.idle)
    let startedAt = performance.now()
    let late: NodeJS.Timeout | undefined
    // one at a time: a server reads one text at a time
    const answered = one.last.then(async () => {
      startedAt = performance.now()
      await one.server.read(text)
      return answerFrom(one.server, one.is, text, question)
    })
    one.last = answered.catch(() => undefined)
    try {
      const answer = await Promise.race([
        answered,
        new Promise<never>((_, reject) => {
          late = setTimeout(() => reject(problem('overrun')), deadlineMs)
        }),
      ])
      const timings = {
        queueMs: startedAt - askedAt,
        executeMs: performance.now() - startedAt,
      }
      return { answer, timings }
    } catch (caught) {
      // whichever way it went wrong, this server is not asked again
      void this.#end(one)
      if (!(caught instanceof Error)) throw caught
      logDefect(`the language server of ${plugin} broke`, caught)
      throw problem('broke')
    } finally {
      clearTimeout(late)
      one.asked -= 1
      one.lastUsed = performance.now()
      if (one.asked === 0 && this.#open.get(key) === one) {
        one.idle = setTimeout(() => void this.#end(one), this.#limits.idleMs)
        one.idle.unref()
      }
    }
  }

  async close(): Promise<void> {
    this.#closed = true
    await Promise.all([...this.#open.values()].map((one) => this.#end(one)))
  }

  async #conversationFor(
    { plugin, conversation: key, about, text }: AskRequest,
    server: LanguageServer,
    shared: string,
  ): Promise<Conversation> {
    const subject = JSON.stringify([plugin, about])
    for (;;) {
      if (this.#closed) throw problem('closed')
      const known = this.#open.get(key)
      if (known?.subject === subject) return known
      if (known !== undefined) {
        await this.#end(known)
        continue
      }
      if (this.#servers < this.#limits.servers) break
      if (this.#ending.size > 0) {
        await Promise.race(this.#ending)
        continue
      }
      const idle = [...this.#open.values()].filter(({ asked }) => asked === 0)
      const oldest = idle.sort((a, b) => a.lastUsed - b.lastUsed)[0]
      if (oldest === undefined) throw problem('busy')
      await this.#end(oldest)
    }
    // nothing is waited for from the count above to the entry below
    const is = server.conversation(about, shared)
    const workspace = path.join(this.#directory, randomUUID())
    fs.mkdirSync(workspace, { recursive: true })
    const one: Conversation = {
      key,
      subject,
      is,
      server: new LanguageServerProcess(is, workspace, text),
      workspace,
      asked: 0,
      last: Promise.resolve(),
      lastUsed: performance.now(),
      idle: undefined,
    }
    this.#servers += 1
    this.#open.set(key, one)
    void one.server.gone.then(() => {
      this.#servers -= 1
      if (this.#open.get(key) === one) this.#open.delete(key)
      fs.rmSync(workspace, { recursive: true, force: true })
    })
    return one
  }

  #end(one: Conversation): Promise<void> {
    clearTimeout(one.idle)
    if (this.#open.get(one.key) === one) this.#open.delete(one.key)
    const ending = one.server.end()
    this.#ending.add(ending)
    return ending.finally(() => this.#ending.delete(ending))
  }
}
