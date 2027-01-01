import { Effect } from 'effect'
import { sql } from 'kysely'
import { beforeAll, describe, expect, it } from 'vitest'
import { postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { Storage } from '@qualy/plugin-storage/server'
import { openings, written } from './support/documents.ts'
import { attach, begin, call, calls, run, script, sent, writes } from './support/engine.ts'
import { installWords } from './support/rooms.ts'

// The files of a conversation (docs/architecture/assistant.md, 4.8): what a
// model is told of one and reads in it, what it is shown, and how long it is
// kept and for whom.

beforeAll(installWords)

const rows = <T>(query: ReturnType<typeof sql>) =>
  runSql(query).pipe(Effect.map((result) => (result as { rows: T[] }).rows))
const long = Array.from({ length: 30 }, (_, at) => `第 ${String(at + 1)} 页\n${'内容'.repeat(300)}`)

describe.runIf(postgresAvailable)('a file that is sent', () => {
  it('goes with its message whole where it is short, and by what it is where it is long', async () => {
    const provider = script(writes('好的。'), writes('好的。'))
    await run(
      provider,
      Effect.gen(function* () {
        const { say, admin } = yield* begin()
        const short = yield* attach(admin, '要求.txt', '周五下午，二楼')
        const book = yield* attach(admin, '规章.pdf', written({ pages: long }))
        const view = yield* say('看一下', { attachmentIds: [short, book] })
        const told = sent(provider.requests[0]!)
        expect(told.tools).toEqual(expect.arrayContaining(['read_file', 'search_file']))
        expect(told.said.at(-1)).toContain(
          '"file":1,"name":"要求.txt","parts":1,"text":"周五下午，二楼"',
        )
        expect(told.said.at(-1)).toContain(
          '"file":2,"name":"规章.pdf","pages":30,"begins":"第 1 页',
        )
        expect(told.said.at(-1)).not.toContain('第 2 页')
        expect(view.entries?.[0]).toMatchObject({
          files: [
            { name: '要求.txt', kept: { id: short, pages: null } },
            { name: '规章.pdf', kept: { id: book, pages: 30 } },
          ],
        })
        // the next one goes on counting
        yield* say('再看这个', { attachmentIds: [yield* attach(admin, '三.txt', '三楼')] })
        expect(sent(provider.requests[1]!).said.at(-1)).toContain('"file":3,"name":"三.txt"')
      }),
    )
  })

  it('has tools about files only where there is something left to read', async () => {
    const provider = script(writes('好的。'), writes('好的。'), writes('好的。'))
    await run(
      provider,
      Effect.gen(function* () {
        const { say, admin } = yield* begin()
        yield* say('你好')
        // what it was given whole, or is shown, it would only read a second time
        yield* say('看一下', {
          attachmentIds: [
            yield* attach(admin, '要求.txt', '周五'),
            yield* attach(admin, '照片.png', written({ pages: [null] })),
          ],
        })
        yield* say('再看', {
          attachmentIds: [yield* attach(admin, '规章.pdf', written({ pages: long }))],
        })
        const has = provider.requests.map((one) => sent(one).tools.includes('read_file'))
        expect(has).toEqual([false, false, true])
      }),
    )
  })

  it('is read, searched and looked at by its number, and every step says so', async () => {
    const provider = script(
      calls(
        call('read_file', { file: 1, from: 12, count: 2 }),
        call('search_file', { file: 1, words: ['第 7 页', '第 70 页'] }),
      ),
      calls(call('look_at_page', { file: 1, page: 5 })),
      calls(call('read_file', { file: 9, from: 1 }), call('read_file', { file: 1, from: 99 })),
      writes('在第 7 页。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { say, admin } = yield* begin()
        const pages = [...long.slice(0, 4), null, ...long.slice(5)]
        const before = openings.count
        const view = yield* say('在哪里', {
          attachmentIds: [yield* attach(admin, '规章.pdf', written({ pages }))],
        })
        const [, read, looked, wrong] = provider.requests.map((one) => sent(one).said)
        const text = read!.join('\n')
        expect(text).toContain('第 12 页')
        expect(text).toContain('第 13 页')
        expect(text).toContain('"next":14')
        // 7, 17 and 27
        expect(text).toContain('"found":[{"page":7')
        expect(text).toContain('"nowhere":["第 70 页"]')
        // a scan has no words to be found
        expect(text).toContain('"onlyToLookAt":[5]')
        // what it asked to see comes right after it was told that it would
        expect(JSON.stringify(provider.requests[2]!.body)).toContain('data:image/jpeg;base64')
        expect(looked!.at(-1)).toContain('Shown by Qualy: file 1, page 5.')
        expect(wrong!.join('\n')).toContain('unknown-file')
        expect(wrong!.join('\n')).toContain('past-the-end')
        expect(
          view.entries?.flatMap((one) =>
            one.kind === 'step' ? [[one.label, one.by, one.outcome, one.state]] : [],
          ),
        ).toEqual([
          ['阅读文件', '规章.pdf', '第 12–13 页', 'done'],
          ['查找文件内容', '规章.pdf', '找到 3 处', 'done'],
          ['查看页面', '规章.pdf', '第 5 页', 'done'],
          ['阅读文件', null, '未能读取', 'failed'],
        ])
        // opened once for each stretch of pages, and not for each question
        expect(openings.count - before).toBeLessThan(8)
      }),
    )
  })

  it('is shown at once where it is a picture, and only the last few are', async () => {
    const provider = script(...Array.from({ length: 6 }, () => writes('看到了。')))
    await run(
      provider,
      Effect.gen(function* () {
        const { say, admin } = yield* begin()
        for (let at = 1; at <= 6; at++)
          yield* say('这是什么', {
            attachmentIds: [yield* attach(admin, `${String(at)}.png`, written({ pages: [null] }))],
          })
        const shown = (at: number) =>
          JSON.stringify(provider.requests[at]!.body).match(/data:image\/jpeg/gu)?.length ?? 0
        expect([shown(0), shown(1), shown(5)]).toEqual([1, 2, 4])
      }),
    )
  })

  it('gives way to what is said later, and can be read again', async () => {
    const wide = Array.from(
      { length: 60 },
      (_, at) => `第 ${String(at + 1)} 页 ${'长'.repeat(2_600)}`,
    )
    const read = (from: number) => calls(call('read_file', { file: 1, from, count: 3 }))
    const provider = script(
      read(1),
      read(4),
      read(7),
      read(10),
      read(13),
      read(16),
      writes('读完了。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { say, admin } = yield* begin()
        const view = yield* say('通读一遍', {
          attachmentIds: [yield* attach(admin, '规章.pdf', written({ pages: wide }))],
        })
        // six readings of some 24 KB each are more than one request holds
        expect(view.turn).toMatchObject({ status: 'completed', broken: null })
        const last = sent(provider.requests.at(-1)!).said.join('\n')
        expect(last).toContain('read it again if it is needed')
        expect(last).toContain('第 16 页')
        expect(last).not.toContain('"text":"第 1 页')
        // and what is kept of the conversation has all of it
        const [kept] = yield* rows<{ n: number }>(
          sql`select count(*)::int as n from assistant_messages where parts::text like '%第 1 页 长%'`,
        )
        expect(kept!.n).toBeGreaterThan(0)
      }),
    )
  })
})

describe.runIf(postgresAvailable)('how long a file is kept', () => {
  const statusOf = (id: string) =>
    Effect.map(
      rows<{ status: string; released: boolean; personal: boolean }>(
        sql`select status, released_at is not null as released, personal from storage_attachments where id = ${id}`,
      ),
      ([row]) => row,
    )

  it('is for good from the moment its message is there, and not before', async () => {
    await run(
      script(writes('好的。')),
      Effect.gen(function* () {
        const { say, admin } = yield* begin()
        const file = yield* attach(admin, '要求.txt', '周五')
        // only staged, it is swept away after a day: nothing refers to it yet
        expect(yield* statusOf(file)).toMatchObject({ status: 'staged', personal: true })
        yield* say('按附件改', { attachmentIds: [file] })
        expect(yield* statusOf(file)).toMatchObject({ status: 'bound', released: false })
      }),
    )
  })

  it('leaves no message behind where the file was swept away before it was sent', async () => {
    await run(
      script(),
      Effect.gen(function* () {
        const { say, admin, read } = yield* begin()
        const file = yield* attach(admin, '要求.txt', '周五')
        // what the sweep leaves while it is at it: a row it has laid its hand on
        yield* runSql(
          sql`update storage_attachments set cleanup_claimed_at = now() where id = ${file}`,
        )
        expect(yield* Effect.flip(say('按附件改', { attachmentIds: [file] }))).toMatchObject({
          reason: 'file-gone',
        })
        expect((yield* read).entries).toEqual([])
      }),
    )
  })

  it('ends with its conversation, and gives its room back', async () => {
    await run(
      script(writes('好的。')),
      Effect.gen(function* () {
        const { say, admin, service, id } = yield* begin()
        const owner = { tenantId: admin.tenantId, ownerUserId: admin.userId }
        const storage = yield* Storage
        const file = yield* attach(admin, '要求.txt', '周五下午')
        yield* say('按附件改', { attachmentIds: [file] })
        expect((yield* storage.personalSpace(owner)).used).toBeGreaterThan(0n)
        yield* service.remove(admin, id)
        expect(yield* statusOf(file)).toMatchObject({ released: true })
        expect((yield* storage.personalSpace(owner)).used).toBe(0n)
      }),
    )
  })

  it('can be taken away by itself: the conversation stays and says that it is gone', async () => {
    const provider = script(
      writes('好的。'),
      calls(call('read_file', { file: 1, from: 1 })),
      writes('文件已经删除了。'),
    )
    await run(
      provider,
      Effect.gen(function* () {
        const { say, admin } = yield* begin()
        const storage = yield* Storage
        const file = yield* attach(admin, '规章.pdf', written({ pages: long }))
        yield* say('按附件改', { attachmentIds: [file] })
        yield* storage.release({ tenantId: admin.tenantId, ownerUserId: admin.userId }, [file])
        const view = yield* say('再读一遍')
        expect(view.entries?.[0]).toMatchObject({ files: [{ kept: { id: null } }] })
        expect(sent(provider.requests[2]!).said.at(-1)).toContain('file-removed')
      }),
    )
  })
})
