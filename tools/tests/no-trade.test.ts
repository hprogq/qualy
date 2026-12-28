import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// What claims are judged by, and what holds them against it, is for any
// institution that judges anything (assessment-design §32.130 ⑥ and ⑨). The
// code, the questions to models and the copy of these plugins therefore name
// no trade, and tell no kinds of files apart: what a file is, and what the
// people in it are called, only the file and the institution say.

const PLUGINS = ['packages/plugins/assessment/check', 'packages/plugins/assessment/basis']

/** words of one kind of institution, or kinds of files somebody would tell apart */
const TRADE =
  /学校|大学|学院|教师|老师|学生|学号|班级|辅导员|公司|医院|机关|车间|证书|奖状|获奖|竞赛|比赛|聊天记录|会议纪要|转写稿|录音|certificate|student|teacher|school|university|college|hospital|chat log|transcript/i

/** a table of how letters are written, which holds every word there is */
const TABLES = ['han-pairs.ts']

const root = path.resolve(import.meta.dirname, '../..')

describe('what claims are judged by', () => {
  it.each(PLUGINS)('names no trade and no kind of file in %s', (plugin) => {
    const files = [
      ...fs
        .readdirSync(path.join(root, plugin, 'src'), { recursive: true, encoding: 'utf8' })
        .map((file) => path.join('src', file)),
      'messages/zh-CN.json',
      'messages/en-US.json',
    ].filter((file) => /\.(tsx?|json)$/.test(file) && !TABLES.some((one) => file.endsWith(one)))
    expect(files.length).toBeGreaterThan(5)
    const named = files.flatMap((file) =>
      fs
        .readFileSync(path.join(root, plugin, file), 'utf8')
        .split('\n')
        .flatMap((line, n) => (TRADE.test(line) ? [`${file}:${n + 1} ${line.trim()}`] : [])),
    )
    expect(named).toEqual([])
  })
})
