import { describe, expect, it, onTestFinished } from 'vitest'
import { Workers, type WorkersOptions } from '../src/server/workers.ts'

const up = async (options: Partial<WorkersOptions> = {}) => {
  const workers = new Workers({
    module: new URL('./brought/worker.ts', import.meta.url),
    count: 1,
    waiting: 4,
    ...options,
  })
  onTestFinished(() => workers.close())
  await workers.start()
  const run = async (request: object, deadlineMs = 5_000) => {
    const parts: unknown[] = []
    const timings = await workers.run(request, deadlineMs, (part) => parts.push(part))
    return { parts, timings }
  }
  return { workers, run }
}

describe.each([
  ['threads', {}],
  ['processes', { processMb: 64 }],
])('%s that do one job at a time', (_, kind) => {
  it('hand on what a job says as it goes', async () => {
    const { run } = await up(kind)
    const { parts, timings } = await run({ do: 'count', times: 3 })
    expect(parts).toEqual([0, 1, 2])
    expect(timings.executeMs).toBeGreaterThan(0)
  })

  it('end a job that does not come back, and have another thread for the next', async () => {
    const { workers, run } = await up(kind)
    const parts: unknown[] = []
    const hanging = workers.run({ do: 'hang' }, 200, (part) => parts.push(part))
    const next = run({ do: 'count' })
    await expect(hanging).rejects.toEqual({ kind: 'overrun' })
    expect(parts).toEqual(['before'])
    const { timings } = await next
    expect(timings.queueMs).toBeGreaterThan(150)
  })

  it('go on after a job was refused or broke', async () => {
    const { run } = await up(kind)
    await expect(run({ do: 'refuse' })).rejects.toEqual({ kind: 'refused', issue: 'not that' })
    await expect(run({ do: 'throw' })).rejects.toEqual({ kind: 'broke' })
    expect((await run({ do: 'count' })).parts).toEqual([0])
  })

  it('are replaced when one is lost, at work or idle', async () => {
    const { run } = await up(kind)
    await expect(run({ do: 'leave' })).rejects.toEqual({ kind: 'lost' })
    await run({ do: 'leave later' })
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect((await run({ do: 'count' })).parts).toEqual([0])
  })

  it('make way for a fresh one after a job, once there has been none for a while', async () => {
    const { run } = await up({ ...kind, freshAfterMs: 150 })
    const nth = async () => (await run({ do: 'say which job this is' })).parts
    expect([await nth(), await nth()]).toEqual([[1], [2]])
    await new Promise((resolve) => setTimeout(resolve, 400))
    expect([await nth(), await nth()]).toEqual([[1], [2]])
  })

  it('turn away what there is no room to wait for', async () => {
    const { workers, run } = await up({ ...kind, waiting: 1 })
    const first = run({ do: 'count' })
    const second = run({ do: 'count' })
    await expect(run({ do: 'count' })).rejects.toEqual({ kind: 'busy' })
    await Promise.all([first, second])
    await workers.close()
    await expect(run({ do: 'count' })).rejects.toEqual({ kind: 'closed' })
  })

  it('do not start when what they run does not load', async () => {
    const module = new URL('./brought/unloadable.ts', import.meta.url)
    await expect(up({ ...kind, module })).rejects.toThrow('ended while coming up')
  })
})

it('a process ends by itself with a job that takes more memory than there is', async () => {
  const { run } = await up({ processMb: 64 })
  await expect(run({ do: 'hoard' }, 20_000)).rejects.toEqual({ kind: 'lost' })
  expect((await run({ do: 'count' })).parts).toEqual([0])
})
