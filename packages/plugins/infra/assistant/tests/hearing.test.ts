import { describe, expect, it, vi } from 'vitest'
import { makeHearing } from '../src/client/hearing.ts'
import type { Current } from '../src/view.ts'

// What a page makes of the words it hears. The conversation is read when
// something was written down, and nothing that comes after that is shown
// before it: a reply never goes from the screen before it stands there again.

const at = (label: string, more: Partial<Current> = {}): Current => ({
  label,
  object: null,
  by: null,
  operation: null,
  component: null,
  icon: 'box',
  names: [],
  text: null,
  written: false,
  ...more,
})
const sync = (writing: string | null = null, revision = 1) => ({
  kind: 'sync',
  revision,
  writing,
  current: null,
})
const words = (from: number, text: string) => ({ kind: 'words', at: from, text })
const changed = { kind: 'changed' }

/** a page that has read the conversation up to its first message */
const page = () => {
  const reads: ((runs: boolean) => void)[] = []
  let revision = 1
  const read = vi.fn(
    () =>
      new Promise<{ runs: boolean }>((resolve) =>
        reads.push((runs) => {
          revision++
          resolve({ runs })
        }),
      ),
  )
  const hearing = makeHearing(read, () => revision)
  const shown: (string | null)[] = []
  hearing.subscribe(() => shown.push(hearing.get()?.writing ?? null))
  return {
    ...hearing,
    read,
    shown,
    hearAll: (...all: readonly unknown[]) => all.forEach(hearing.hear),
    /** the answer to the read that is on its way */
    answer: async (runs = true) => {
      await vi.waitFor(() => expect(reads).toHaveLength(1))
      reads.shift()!(runs)
      // The page goes on a task after it was answered. That task is set by the
      // time this one is over, and one set after it for as long comes after it,
      // however busy the machine is.
      await new Promise((later) => setImmediate(later))
      await new Promise((later) => setTimeout(later))
    },
  }
}

describe('what is heard of a turn', () => {
  it('is put together as it comes, and nothing is read for it', () => {
    const { hearAll, get, read } = page()
    expect(get()).toBeNull()
    hearAll(sync('有两间'), words(3, '空着，'), words(6, '都可以坐十个人。'))
    expect(get()).toEqual({ writing: '有两间空着，都可以坐十个人。', current: null })
    hearAll({ kind: 'step', current: at('正在编写', { text: 'fn ' }) })
    hearAll({ kind: 'text', at: 3, text: 'total() {}' })
    expect(get()!.current).toEqual(at('正在编写', { text: 'fn total() {}' }))
    // from its first letter on it is another reply
    hearAll(words(0, '改好了。'), { kind: 'step', current: null })
    expect(get()).toEqual({ writing: '改好了。', current: null })
    // what a newer server says besides is passed over
    hearAll({ kind: 'mood', of: 'the model' }, 'nonsense')
    expect(get()!.writing).toBe('改好了。')
    expect(read).not.toHaveBeenCalled()
  })

  it('stays as it is until what was written down has been read', async () => {
    const { hearAll, get, read, answer } = page()
    hearAll(sync('先查一下。'))
    hearAll(changed, words(0, ''), { kind: 'step', current: at('正在查找') })
    // the reply is not in the conversation the page has yet
    expect(get()).toEqual({ writing: '先查一下。', current: null })
    hearAll(changed, words(0, '找到'))
    expect(read).toHaveBeenCalledOnce()
    await answer()
    // the second time was written down while the first was read: that is read too
    expect(get()).toEqual({ writing: null, current: at('正在查找') })
    await answer()
    expect(get()).toEqual({ writing: '找到', current: at('正在查找') })
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('reads first where it is told against more than the page has', async () => {
    const { hearAll, get, answer } = page()
    hearAll(sync('接着', 4))
    expect(get()).toBeNull()
    await answer()
    expect(get()!.writing).toBe('接着')
  })

  it('is over with the turn, whose reply stands in the conversation by then', async () => {
    const { hearAll, silence, answer, get, shown, read } = page()
    hearAll(sync('好的。'), changed, words(0, ''))
    // the connection ends with the turn, and before anything was read
    silence()
    expect(get()!.writing).toBe('好的。')
    await answer(false)
    expect(get()).toBeNull()
    expect(shown).toEqual(['好的。', null])
    expect(read).toHaveBeenCalledOnce()
  })

  it('is shown until it can be read where the connection is lost in the middle', async () => {
    const { hearAll, silence, answer, get } = page()
    hearAll(sync('有两间'))
    silence()
    expect(get()!.writing).toBe('有两间')
    await answer()
    // from here on it is as it is read
    expect(get()).toBeNull()
    // and with a connection again, as it is heard
    hearAll(sync('有两间空着', 2))
    expect(get()!.writing).toBe('有两间空着')
  })
})
