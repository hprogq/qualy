import { describe, expect, it } from 'vitest'
import { dayStands, nameStands } from '../src/charters/naming.ts'

// What a model says of a file is taken only where the file says it.

describe('a name a model read out of a file', () => {
  it('stands where the file has it, however many lines it is set in', () => {
    const file =
      '澄技协〔2025〕7 号\n技能竞赛\n奖励办法（试行）\n第一条 为鼓励参加技能竞赛，制定本办法。'
    expect(nameStands('技能竞赛奖励办法（试行）', file)).toBe(true)
    expect(nameStands('技能竞赛 奖励办法(试行)', file)).toBe(true)
    expect(nameStands('合理化建议管理办法', file)).toBe(false)
  })

  it('stands with a badge between its lines, or a word of it said twice', () => {
    const between = '志愿服务工作\n徽标\n记录与认定管理办法（试行）\n为规范志愿服务工作的记录'
    expect(nameStands('志愿服务工作记录与认定管理办法（试行）', between)).toBe(true)
    expect(
      nameStands(
        '职工技术协会关于印发职工技术协会技能竞赛奖励办法的通知',
        '职工技术协会关于印发\n技能竞赛奖励办法的通知\n现将《职工技术协会技能竞赛奖励办法》印发',
      ),
    ).toBe(true)
  })

  it('does not stand with a number the file does not have, or by a few letters', () => {
    expect(nameStands('记录管理办法（2026 版）', '记录管理办法（2025 版）')).toBe(false)
    expect(nameStands('办法', '记录管理规定')).toBe(false)
    expect(nameStands('', '记录管理规定')).toBe(false)
  })
})

describe('a day a model read out of a file', () => {
  it('stands however the file writes it, and nowhere else', () => {
    expect(dayStands('2025-03-08', '自 2025年3月8日起施行')).toBe(true)
    expect(dayStands('2025-03-08', '自二〇二五年三月八日起施行')).toBe(true)
    expect(dayStands('2025-03-08', 'effective March 8, 2025')).toBe(true)
    expect(dayStands('2025-03-08', '自 2024 年 3 月 9 日起施行')).toBe(false)
    expect(dayStands('2025-02-30', '自 2025年2月30日起施行')).toBe(false)
  })
})
