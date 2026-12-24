/**
 * One language server: started, asked, ended.
 *
 * It is somebody else's program reading what somebody wrote, so what it does
 * is not relied on: it has a directory and an environment of its own, what it
 * asks of us is answered with nothing, and it is ended with everything it
 * started whether or not it goes by itself.
 */

import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import type { LanguageConversation } from '../../module.ts'
import { deferred, type Deferred } from '../deferred.ts'
import { expendable } from '../expendable.ts'
import { framed, unframer } from './frames.ts'

/** the server answered that it cannot say, which is an answer */
export class NothingToSay extends Error {}

interface Reply {
  readonly id?: number | string
  readonly method?: string
  readonly params?: { readonly items?: readonly unknown[] }
  readonly result?: unknown
  readonly error?: unknown
}

/** what this side of the conversation understands, which is little on purpose */
const CAPABILITIES = {
  general: { positionEncodings: ['utf-16'] },
  textDocument: {
    completion: {
      completionItem: {
        snippetSupport: true,
        documentationFormat: ['markdown'],
        tagSupport: { valueSet: [1] },
      },
    },
    hover: { contentFormat: ['markdown'] },
    signatureHelp: {
      signatureInformation: {
        documentationFormat: ['markdown'],
        parameterInformation: { labelOffsetSupport: true },
      },
    },
  },
}

/**
 * A native program knows no limit, and what it takes is not there for the
 * programs that score. Linux holds it to its allowance; the machine of a
 * developer does without.
 */
const heldTo = ({
  command,
  args,
  memoryMb,
}: LanguageConversation): readonly [command: string, args: readonly string[]] =>
  process.platform === 'linux'
    ? ['/bin/sh', ['-c', 'ulimit -d "$0" && exec "$@"', String(memoryMb * 1024), command, ...args]]
    : [command, args]

/** how long one that was told to go may take over it */
const GOES_WITHIN_MS = 1_000

export class LanguageServerProcess {
  /** settled once it is gone, with everything it started */
  readonly gone: Promise<void>
  readonly document: { readonly uri: string; readonly path: string }
  readonly #language: string
  readonly #child: ChildProcess
  readonly #waiting = new Map<number, Deferred<unknown>>()
  readonly #started: Promise<void>
  #isGone = false
  #asked = 0
  #version = 0
  #text: string | undefined

  /**
   * `text` is what it will be asked about first. Servers look at the disk
   * before they listen, so it is there like the files around it; every later
   * text is only told.
   */
  constructor(conversation: LanguageConversation, workspace: string, text: string) {
    this.#language = conversation.language
    const files = { ...conversation.files, [conversation.document]: text }
    for (const [name, content] of Object.entries(files)) {
      const file = path.join(workspace, name)
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, content)
    }
    const at = path.join(workspace, conversation.document)
    this.document = { uri: pathToFileURL(at).href, path: at }
    const child = spawn(...heldTo(conversation), {
      cwd: workspace,
      env: conversation.env,
      // its complaints would carry what was written
      stdio: ['pipe', 'pipe', 'ignore'],
      // the head of a group of its own, which can be ended as a whole
      detached: true,
    })
    this.#child = child
    expendable(child.pid)
    // whoever writes to one that is gone learns it from `gone`
    child.stdin.on('error', () => undefined)
    const hear = unframer((message) => this.#hear(message as Reply))
    child.stdout.on('data', (chunk: Buffer) => {
      try {
        hear(chunk)
      } catch {
        this.#kill()
      }
    })
    const { promise, resolve } = deferred<void>()
    this.gone = promise
    const onGone = (): void => {
      this.#isGone = true
      this.#kill()
      for (const { reject } of this.#waiting.values()) reject(new Error('the server is gone'))
      this.#waiting.clear()
      resolve()
    }
    child.once('error', onGone)
    child.once('exit', onGone)
    if (child.pid !== undefined) {
      try {
        // whoever runs programs goes first
        os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL)
      } catch {
        // it may be gone already
      }
    }
    const folder = pathToFileURL(workspace).href
    this.#started = this.request('initialize', {
      processId: null,
      rootUri: folder,
      workspaceFolders: [{ uri: folder, name: 'text' }],
      capabilities: CAPABILITIES,
    }).then(() => this.#tell('initialized', {}))
    // whoever asks next hears of it; until then nobody does
    this.#started.catch(() => undefined)
  }

  /** has the server read this text, unless it is what it read last */
  async read(text: string): Promise<void> {
    await this.#started
    if (text === this.#text) return
    this.#version += 1
    if (this.#text === undefined) {
      this.#tell('textDocument/didOpen', {
        textDocument: {
          uri: this.document.uri,
          languageId: this.#language,
          version: this.#version,
          text,
        },
      })
    } else {
      this.#tell('textDocument/didChange', {
        textDocument: { uri: this.document.uri, version: this.#version },
        contentChanges: [{ text }],
      })
    }
    this.#text = text
  }

  request(method: string, params: object): Promise<unknown> {
    if (this.#isGone) return Promise.reject(new Error('the server is gone'))
    const reply = deferred<unknown>()
    this.#asked += 1
    this.#waiting.set(this.#asked, reply)
    this.#send({ id: this.#asked, method, params })
    return reply.promise
  }

  /** asks it to go, and sees to it */
  end(): Promise<void> {
    this.#child.stdin!.end()
    const timer = setTimeout(() => this.#kill(), GOES_WITHIN_MS)
    return this.gone.finally(() => clearTimeout(timer))
  }

  #tell(method: string, params: object): void {
    this.#send({ method, params })
  }

  #send(message: object): void {
    this.#child.stdin!.write(framed({ jsonrpc: '2.0', ...message }))
  }

  #hear({ id, method, params, result, error }: Reply): void {
    if (method !== undefined) {
      // a request of its own, which it may wait on; a notice needs nothing
      if (id !== undefined) this.#send({ id, result: params?.items?.map(() => null) ?? null })
      return
    }
    const waiting = this.#waiting.get(id as number)
    this.#waiting.delete(id as number)
    if (error === undefined) waiting?.resolve(result)
    else waiting?.reject(new NothingToSay())
  }

  #kill(): void {
    const { pid } = this.#child
    if (pid === undefined) return
    try {
      process.kill(-pid, 'SIGKILL')
    } catch {
      // nobody of that group is left
    }
  }
}
