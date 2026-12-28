import { describe, expect, it } from 'vitest'
import { lineOf, linesIn } from '../src/copied.ts'

// Models asked for lines with their places answer in more ways than one.

describe('the lines of a page a model wrote down', () => {
  it('are taken from an answer however it is written down', () => {
    expect(lineOf('120,85,880,140 第一行 2025')).toEqual({
      text: '第一行 2025',
      place: [120, 85, 880, 140],
    })
    expect(lineOf('第一行')).toEqual({ text: '第一行', place: null })
    // pixels instead of thousandths say nothing about where
    expect(lineOf('120,85,1880,2140 第一行').place).toBeNull()
    // or under names nobody asked for, in either order, whole or broken off
    const line = { text: '甲', place: [10, 20, 300, 40] }
    for (const said of [
      '{"lines":[{"bbox_2d":[10,20,300,40],"text":"甲"},{"bbox_2d":[10,60,300,80],"text":"乙"}]}',
      '[{"lines":"甲","pos":[10,20,300,40],"text":"甲"},{"pos":[10,60,300,80],"text":"乙"}]',
      '[{"lines":["10,20,300,40"],"text":"甲"},{"lines":["10,60,300,80"],"text":"乙"}]',
      '[{"lines":["10,20,300,40 甲"},{"text":"乙","位置":[10,60,300,80]},{"text":"丙","位',
      '{"lines":["10,20,300,40","甲","10,60,300,80","乙"]}',
      '{"lines":["[10,20,300,40]","甲","10, 60, 300, 80：","乙"]}',
    ]) {
      expect(linesIn(said)).toEqual([line, { text: '乙', place: [10, 60, 300, 80] }])
    }
    // or with a quote or a bracket lost on the way, which is no reason to lose the words
    for (const said of [
      '[{"lines":[{"10,20,300,40,"甲"},{"10,60,300,80,"乙"}]}]',
      '[{"lines":[{"10,20,300,40],"甲"},{"10,60,300,80],"乙"}]}]',
      '[["10,20,300,40,"甲"],["10,60,300,80,"乙"]]',
      '10,20,300,40 甲\n10,60,300,80 乙',
    ]) {
      expect(linesIn(said)).toEqual([line, { text: '乙', place: [10, 60, 300, 80] }])
    }
    // what is written in the words themselves stays, commas and quotes and numbers
    expect(
      linesIn(
        '[{"lines":[{"10,20,300,40,"State of Vermont,"},{"10,60,300,80],"Level: \\"B\\" (1), 2,3,4,5 of them"},{"10,90,300,99],"End."}]}]',
      ).map(({ text }) => text),
    ).toEqual(['State of Vermont,', 'Level: "B" (1), 2,3,4,5 of them', 'End.'])
    // one that broke off in the middle still has its lines
    expect(linesIn('{"lines":["10,20,300,40 甲","10,60,300,80 乙 \\"丙\\"","10,1')).toEqual([
      { text: '甲', place: [10, 20, 300, 40] },
      { text: '乙 "丙"', place: [10, 60, 300, 80] },
    ])
  })
})
