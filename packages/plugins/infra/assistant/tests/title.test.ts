import { describe, expect, it } from 'vitest'
import { shortTitle, titleIn } from '../src/server/title.ts'

describe('conversation titles', () => {
  it.each([
    ['改成一项0.4，剩下的不变', '改成一项0.4，剩下的不变'],
    ['我现在都有什么公式？', '我现在都有什么公式'],
    ['.5 分一项', '.5 分一项'],
    ['2025-2026 学年（上）加分规则。', '2025-2026 学年（上）加分规则'],
    ['《综测章程》解读', '《综测章程》解读'],
    ['加分规则.txt', '加分规则.txt'],
    ['第一行\n第二行', '第一行 第二行'],
    ['校'.repeat(20), '校'.repeat(16)],
    ['？！', ''],
  ])('calls a conversation that opens with %j %j', (text, title) => {
    expect(shortTitle(text)).toBe(title)
  })

  it.each([
    ['“计分规则检查！”', '计分规则检查'],
    ['**单项 0.4 分调整**', '单项 0.4 分调整'],
    ['「A」和「B」对比', '「A」和「B」对比'],
    ['单项调整为0.4', '单项调整为0.4'],
    ['公式？什么公式？我没有看到', ''],
    ['标题\n说明', ''],
    ['校'.repeat(17), ''],
  ])('reads %j as %j', (output, title) => {
    expect(titleIn(output)).toBe(title)
  })
})
