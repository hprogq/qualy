import { describe, expect, it } from 'vitest'
import { shortTitle, titleIn } from '../src/server/title.ts'

describe('conversation titles', () => {
  it.each([
    ['改成一项0.4，剩下的不变', '改成一项0.4，剩下的不变'],
    ['我现在都有哪些会议？', '我现在都有哪些会议'],
    ['.5 分一项', '.5 分一项'],
    ['2025-2026 年度（上）会议安排。', '2025-2026 年度（上）会议安排'],
    ['《会议章程》解读', '《会议章程》解读'],
    ['会议安排.txt', '会议安排.txt'],
    ['第一行\n第二行', '第一行 第二行'],
    ['会'.repeat(20), '会'.repeat(16)],
    ['？！', ''],
  ])('calls a conversation that opens with %j %j', (text, title) => {
    expect(shortTitle(text)).toBe(title)
  })

  it.each([
    ['“会议安排检查！”', '会议安排检查'],
    ['**单项 0.4 分调整**', '单项 0.4 分调整'],
    ['「A」和「B」对比', '「A」和「B」对比'],
    ['单项调整为0.4', '单项调整为0.4'],
    ['会议？什么会议？我没有看到', ''],
    ['标题\n说明', ''],
    ['会'.repeat(17), ''],
  ])('reads %j as %j', (output, title) => {
    expect(titleIn(output)).toBe(title)
  })
})
