import { describe, expect, it } from 'vitest'
import { counterpartOf } from '../src/charters/changes.ts'
import { shortened, textDiff } from '../src/client/kit/text-diff.ts'
import { tableDiff } from '../src/client/kit/table-diff.ts'
import { likeliest } from '../src/client/question/likeliest.ts'

// What two editions say differently, and which clause of another regulation
// takes the place of one.

const shown = (was: string, now: string) =>
  shortened(textDiff(was, now)).map(({ kind, text }) =>
    kind === 'was' ? `[-${text}]` : kind === 'now' ? `[+${text}]` : text,
  )

describe('a change in a long text', () => {
  const before = '甲'.repeat(60)
  const after = '乙'.repeat(60)

  it('is read with a few words on either side of it', () => {
    expect(shown(`${before}加5分${after}`, `${before}加3分${after}`)).toEqual([
      `……${'甲'.repeat(33)}加`,
      '[-5]',
      '[+3]',
      `分${'乙'.repeat(33)}……`,
    ])
  })

  it('has what stands between two of them read whole where that is short', () => {
    expect(shown('国家级加5分，省级加3分。', '国家级加3分，省级加2分。')).toEqual([
      '国家级加',
      '[-5]',
      '[+3]',
      '分，省级加',
      '[-3]',
      '[+2]',
      '分。',
    ])
  })
})

describe('two tables', () => {
  const HEAD = ['级别', '主持人', '参与人']
  const how = (was: readonly string[][], now: readonly string[][]) =>
    tableDiff(was, now).map((pair) => `${pair.how} ${(pair.now ?? pair.was).join('/')}`)

  it('are compared row by row, one that is otherwise beside the one it was', () => {
    expect(
      how(
        [HEAD, ['国家级', '5', '3'], ['省级', '3', '2'], ['市级', '1', '0.5']],
        [HEAD, ['国家级', '4', '3'], ['省级', '3', '2'], ['校级', '0.5', '0.2']],
      ),
    ).toEqual([
      'same 级别/主持人/参与人',
      'changed 国家级/4/3',
      'same 省级/3/2',
      'added 校级/0.5/0.2',
      'removed 市级/1/0.5',
    ])
  })

  it('have a row that came between two others told from those', () => {
    expect(
      how(
        [HEAD, ['国家级', '5', '3'], ['市级', '1', '1']],
        [HEAD, ['国家级', '5', '3'], ['省级', '3', '2'], ['市级', '1', '1']],
      ),
    ).toEqual(['same 级别/主持人/参与人', 'same 国家级/5/3', 'added 省级/3/2', 'same 市级/1/1'])
  })
})

describe('the clause of another regulation that takes the place of one', () => {
  const clause = (path: string, whole: string, kind: 'clause' | 'section' = 'clause') => ({
    kind,
    path,
    whole,
  })

  it('is the one that says the most of the same, and not the one that holds it', () => {
    const own = '参加市级以上竞赛获得名次的，国家级加3分，省级加2分。同一赛事只计最高分。'
    const among = [
      clause(
        '第一条',
        `加分标准如下：\n（一）${own}\n（二）参加献血的，每次加1分，由校医院出具证明。\n（三）担任学生干部的，按考核结果加分。`,
      ),
      clause('第一条（一）', own),
      clause('第一条（二）', '参加献血的，每次加1分，由校医院出具证明。'),
    ]
    expect(
      counterpartOf(
        { path: '第三条', body: '参加市级以上竞赛获得名次的，国家级加5分，省级加3分。' },
        among,
      )?.path,
    ).toBe('第一条（一）')
  })

  it('is told by its number where two say the same, and is none where nothing is alike', () => {
    const words = '每次按实际时长计算，不足一小时的不计。'
    const among = [clause('第二条', words), clause('第五条', words)]
    expect(counterpartOf({ path: '第五条', body: words }, among)?.path).toBe('第五条')
    expect(counterpartOf({ path: '第二条', body: '由办公室负责解释。' }, among)).toBeNull()
    // a heading is no clause, whatever it says
    expect(
      counterpartOf({ path: '', body: words }, [clause('第一章', words, 'section')]),
    ).toBeNull()
  })

  it('is looked for first in the charter that is called the same', () => {
    const others = [
      { id: 'a', title: '仓库安全管理规定' },
      { id: 'b', title: '职工培训学时管理办法（2026年修订）' },
    ]
    expect(likeliest({ title: '职工培训学时管理办法' }, others)).toBe('b')
    expect(likeliest({ title: '车辆使用细则' }, others)).toBeNull()
  })
})
