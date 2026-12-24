import { Effect, Result } from 'effect'
import { describe, expect, it } from 'vitest'
import type { LanguageQuestion } from '../src/language.ts'
import type { Json } from '../src/module.ts'
import { openSandbox } from './support.ts'

const at = { line: 2, column: 5 }

const opened = async (conversations: { servers?: number; idleMs?: number } = {}) => {
  const { client } = await openSandbox({ conversations })
  const ask = (
    text: string,
    question: LanguageQuestion = { ask: 'explain', at },
    {
      conversation = 'one',
      about = null,
      plugin = '@test/plugin',
      deadlineMs = 5_000,
    }: { conversation?: string; about?: Json; plugin?: string; deadlineMs?: number } = {},
  ) =>
    Effect.runPromise(
      client.Ask({ plugin, conversation, about, text, question, deadlineMs }).pipe(
        Effect.map(({ answer }) => answer.found),
        Effect.result,
        Effect.map((result) => (Result.isSuccess(result) ? result.success : result.failure._tag)),
      ),
    )
  /** what the server that answers says of itself */
  const about = async (options: { conversation?: string; about?: Json } = {}) => {
    const found = (await ask('about me', undefined, options)) as { words: string }
    return JSON.parse(found.words) as {
      started: number
      about: string
      env: string[]
      allowance?: number
    }
  }
  return { ask, about }
}

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

describe('what a language server is asked', () => {
  it('comes back as an editor can use it, whichever way the server says it', async () => {
    const { ask } = await opened()
    expect(await ask('text', { ask: 'complete', at })).toEqual([
      { label: 'round', kind: 2, detail: '(places : Int) -> Decimal' },
      {
        label: 'if',
        kind: 15,
        words: 'of Things',
        text: 'if ${1} {}',
        snippet: true,
        range: { line: 2, column: 3, endLine: 2, endColumn: 5 },
        sort: 'z',
      },
    ])
    expect(await ask('text')).toEqual({
      words: 'a Decimal\n\nand more',
      range: { line: 2, column: 4, endLine: 2, endColumn: 8 },
    })
    expect(await ask('text', { ask: 'define', at })).toEqual({
      line: 5,
      column: 2,
      endLine: 5,
      endColumn: 3,
    })
    expect(await ask('text', { ask: 'rename', at, to: 'other' })).toEqual([
      { range: { line: 1, column: 1, endLine: 1, endColumn: 4 }, text: 'other' },
    ])
    expect(await ask('one\ntwo?three\r\nend\n', { ask: 'format' })).toBe('one\nthree\r\nend!\n')
  })

  it('keeps the parameters in their places when the words around them change', async () => {
    const { ask } = await opened()
    const found = (await ask('text', { ask: 'signature', at })) as {
      label: string
      parameters: [number, number][]
      active: number
    }
    expect(found.label).toBe('f(a : Decimal, b : Date) -> Decimal')
    expect(found.parameters.map(([from, to]) => found.label.slice(from, to))).toEqual([
      'a : Decimal',
      'b : Date',
    ])
    expect(found.active).toBe(1)
  })

  it('is nothing where there is nothing to say, or it is not of this text', async () => {
    const { ask } = await opened()
    expect(await ask('blank')).toBeNull()
    expect(await ask('elsewhere', { ask: 'define', at })).toBeNull()
    expect(await ask('elsewhere', { ask: 'rename', at, to: 'other' })).toBeNull()
  })
})

describe('a conversation', () => {
  it('has a server with nothing but what it was given', async () => {
    const { about } = await opened()
    const self = await about({ about: { level: 1 } })
    expect(self.about).toBe('{"level":1}')
    expect(self.env).toContain('ONLY')
    expect(self.env).not.toContain('PATH')
    expect(self.env).not.toContain('HOME')
  })

  it.runIf(process.platform === 'linux')(
    'has a server held to its allowance of memory',
    async () => {
      const { about } = await opened()
      expect((await about()).allowance).toBe(4096 * 1024 * 1024)
    },
  )

  it('keeps its server from question to question, and has a new one for another subject', async () => {
    const { about } = await opened()
    const first = await about({ about: 1 })
    expect((await about({ about: 1 })).started).toBe(first.started)
    expect((await about({ about: 2 })).started).toBeGreaterThan(first.started)
  })

  it('goes on after its server crashed, hung or talked nonsense', async () => {
    const { ask, about } = await opened()
    expect(await ask('crash')).toBe('SandboxBroke')
    expect(await ask('hang', undefined, { deadlineMs: 300 })).toBe('SandboxOverrun')
    expect(await ask('gibberish')).toBe('SandboxBroke')
    expect((await about()).about).toBe('null')
  })

  it('takes one question after another, each with the text it came with', async () => {
    const { ask } = await opened()
    const texts = ['blank', 'one', 'blank again', 'two', 'blank']
    const found = await Promise.all(texts.map((text) => ask(text)))
    expect(found.map((one) => one === null)).toEqual([true, false, true, false, true])
  })

  it('makes room for others when it is the one longest idle', async () => {
    const { about } = await opened({ servers: 2 })
    const first = await about({ conversation: 'a' })
    const second = await about({ conversation: 'b' })
    await about({ conversation: 'c' })
    expect((await about({ conversation: 'b' })).started).toBe(second.started)
    expect((await about({ conversation: 'a' })).started).toBeGreaterThan(first.started)
  })

  it('is turned away when everybody is in the middle of something', async () => {
    const { ask } = await opened({ servers: 1 })
    const busy = ask('hang', undefined, { conversation: 'a', deadlineMs: 400 })
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(await ask('text', undefined, { conversation: 'b' })).toBe('SandboxBusy')
    expect(await busy).toBe('SandboxOverrun')
    expect(await ask('text', undefined, { conversation: 'b' })).toMatchObject({ words: /a Dec/ })
  })

  it('ends its server with all that it started, when idle for long enough', async () => {
    const { ask } = await opened({ idleMs: 100 })
    const { words } = (await ask('start another')) as { words: string }
    expect(alive(Number(words))).toBe(true)
    await expect.poll(() => alive(Number(words)), { timeout: 5_000 }).toBe(false)
  })

  it('is not to be had where there is no server', async () => {
    const { ask } = await opened()
    expect(await ask('text', undefined, { plugin: '@test/nothing' })).toBe('SandboxLacks')
    expect(await ask('text', undefined, { plugin: '@test/nowhere' })).toBe('SandboxLacks')
  })
})
