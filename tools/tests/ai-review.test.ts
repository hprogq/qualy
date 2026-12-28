import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { isLook } from '../ai/review/papers.ts'
import { type Result, scoreOf } from '../ai/review/score.ts'
import { pagePath, paperOf, SET, type SetClaim } from '../ai/review/set.ts'

// The claims the checks are measured by. No model is asked here: only that
// the set holds together, and that it is scored as it says.

const EMPTY: Omit<Result, 'id'> = { fields: [], values: [], conditions: [], notices: [] }

describe('the claims the checks are measured by', () => {
  it('name people, files and fields that are there', () => {
    for (const {
      id,
      person,
      files,
      question,
      filed,
      marks,
      values,
      unmet,
      mayBeUnmet = [],
    } of SET.claims) {
      expect(SET.people[person], id).toBeDefined()
      for (const file of files) {
        const { page, look } = paperOf(file)
        expect(fs.existsSync(pagePath(page)), `${id}: ${file}`).toBe(true)
        expect(isLook(look), `${id}: ${file}`).toBe(true)
      }
      const keys = question.fields.map(({ key }) => key)
      const decided = question.fields.filter((field) => field.decided).map(({ key }) => key)
      expect(keys, id).toEqual(expect.arrayContaining(Object.keys(filed)))
      expect(['subject', ...keys], id).toEqual(expect.arrayContaining(Object.keys(marks)))
      expect(decided, id).toEqual(expect.arrayContaining(Object.keys(values)))
      for (const point of [...unmet, ...mayBeUnmet]) {
        expect(question.points[point - 1]?.kind, `${id}: point ${point}`).toBe('condition')
      }
      for (const { key, type, options } of question.fields) {
        if (type === 'choice') expect(options, `${id}: ${key}`).toBeDefined()
      }
    }
  })

  it('are each called something else, and every page is somebody’s', () => {
    const ids = SET.claims.map(({ id }) => id)
    expect(new Set(ids).size).toBe(ids.length)
    const used = new Set(SET.claims.flatMap(({ files }) => files.map((file) => paperOf(file).page)))
    const pages = fs
      .readdirSync(path.dirname(pagePath('any')))
      .map((name) => path.basename(name, '.html'))
    expect(pages.toSorted()).toEqual([...used].toSorted())
  })

  it('come from many kinds of organisations, none of them most of it', () => {
    const { byArea } = scoreOf(
      SET.claims,
      SET.claims.map(({ id }) => ({ ...EMPTY, id })),
    )
    expect(byArea.size).toBeGreaterThanOrEqual(8)
    for (const { claims } of byArea.values()) expect(claims).toBeLessThan(SET.claims.length / 2)
  })
})

describe('a result held against what is right', () => {
  const claim: SetClaim = {
    id: 'one',
    set: 'first',
    area: 'a',
    files: [],
    question: {
      title: '',
      rule: null,
      fields: [],
      points: [
        { kind: 'condition', text: '' },
        { kind: 'condition', text: '' },
        { kind: 'condition', text: '' },
      ],
    },
    person: '',
    filed: {},
    marks: {
      subject: ['same'],
      hours: ['differs'],
      date: ['same', 'unsaid'],
      place: ['unsaid'],
    },
    values: { hours: 2.5, level: '高级', passed: true },
    unmet: [1],
    mayBeUnmet: [2],
  }
  const says = (field: string, one: 'same' | 'differs' | 'unsaid') => ({
    field,
    says: one,
    found: null,
    note: null,
  })
  const result = (over: Partial<Result> = {}): Result => ({
    id: 'one',
    fields: [says('subject', 'same'), says('hours', 'differs'), says('date', 'same')],
    values: [
      { determinationId: 'hours', value: '2.50' },
      { determinationId: 'level', value: ' 高级' },
      { determinationId: 'passed', value: true },
    ],
    conditions: [
      { basisId: 'question:1', says: 'unmet', note: '' },
      { basisId: 'question:2', says: 'unmet', note: '' },
      { basisId: 'question:3', says: 'met', note: '' },
      { basisId: 'round:3', says: 'unmet', note: '' },
    ],
    notices: [],
    ...over,
  })

  it('counts what is right, and says nothing against it', () => {
    const { all, misses } = scoreOf([claim], [result()])
    expect(all).toMatchObject({ claims: 1, marks: 4, right: 4, mismatches: 1, caught: 1 })
    expect(all).toMatchObject({ values: 3, valuesRight: 3, unmet: 1, unmetFound: 1, unmetWrong: 0 })
    expect(misses).toEqual([])
  })

  it('tells what was held back from what was said for sure and wrong', () => {
    const { all } = scoreOf(
      [claim],
      [
        result({
          fields: [says('subject', 'differs'), says('hours', 'unsaid'), says('place', 'same')],
        }),
      ],
    )
    // the date may be left open, the hours may not, and the other two are plainly wrong
    expect(all).toMatchObject({ right: 1, wrong: 2, caught: 0, alarms: 1 })
  })

  it('counts a value that is not there apart from a wrong one', () => {
    const { all } = scoreOf(
      [claim],
      [
        result({
          values: [{ determinationId: 'hours', value: '25' }],
          conditions: [{ basisId: 'question:3', says: 'unmet', note: '' }],
        }),
      ],
    )
    expect(all).toMatchObject({ valuesRight: 0, valuesWrong: 1, unmetFound: 0, unmetWrong: 1 })
  })

  it('counts remarks where there is something to remark on, and where there is nothing', () => {
    const remark = [{ kind: 'void', note: '盖有作废章' }]
    const noted = { ...claim, notice: ['作废'] }
    expect(scoreOf([noted], [result({ notices: remark })]).all.remarksFound).toBe(1)
    expect(scoreOf([noted], [result()]).all.remarksFound).toBe(0)
    expect(scoreOf([claim], [result({ notices: remark })]).all.remarksIdle).toBe(1)
    const free = { ...claim, mayBeNoticed: true }
    expect(scoreOf([free], [result({ notices: remark })]).all.remarksIdle).toBe(0)
  })

  it('keeps every kind of organisation apart, and one that came to nothing in the count', () => {
    const other = { ...claim, id: 'two', area: 'b' }
    const failed = { ...result(), id: 'two', error: 'it broke' }
    const { all, byArea } = scoreOf([claim, other], [result(), failed])
    expect(all).toMatchObject({ claims: 2, failed: 1, marks: 4 })
    expect(byArea.get('a')).toMatchObject({ claims: 1, failed: 0 })
    expect(byArea.get('b')).toMatchObject({ claims: 1, failed: 1 })
  })
})
