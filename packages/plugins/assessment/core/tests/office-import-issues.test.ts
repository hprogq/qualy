import { describe, expect, it } from 'vitest'
import { sayIssue } from '../src/client/office/import-issues.ts'
import { speaks } from './support/speaks.ts'

// What an import problem says to somebody with the file open beside it: which
// cell, and what is wrong there. A code nobody wrote words for still says so.

const words = {
  number: '学工号',
  columns: new Map([
    ['evidence.times', '缺勤次数'],
    ['recognition.rec-level', '级别'],
  ]),
}
const said = (reason: string, field: string | null = null, more: object = {}) =>
  sayIssue({ severity: 'error', field, reason, ...more }, words)

const OTHER = /存在问题/

describe('the words an import problem gets', () => {
  speaks('zh-CN')

  it('names the column a cell is in, as the file is headed', () => {
    expect(said('integer-syntax', 'evidence.times')).toBe('缺勤次数：不是整数')
    expect(said('choice-unknown', 'recognition.rec-level')).toBe('级别：不是可选的值')
    expect(said('recognition-required', 'recognition.rec-level')).toBe('级别：必填项为空')
    expect(said('too-long', 'basis')).toBe('认定理由：内容过长')
  })

  it('says who the roster has where the file calls them something else', () => {
    expect(
      sayIssue(
        { severity: 'warning', field: 'displayName', reason: 'name-mismatch' },
        { ...words, found: '王书晨' },
      ),
    ).toBe('姓名与名单不一致，名单中为王书晨')
    expect(said('participant-not-found', 'businessNo')).toBe('该学工号不在您可认定的名单中')
    expect(said('business-no-required', 'businessNo')).toBe('未填写学工号')
  })

  it('tells a value past the bounds of its field from a day outside the round', () => {
    expect(said('out-of-range', 'evidence.times')).not.toBe(
      said('out-of-material-range', 'evidence.times'),
    )
  })

  it('has some for everything a file or a row can be refused for', () => {
    const reasons = [
      // the proof of its columns, and the reading of the file itself
      ...['column-missing', 'column-unknown', 'column-header-mismatch'],
      ...['metadata-missing', 'metadata-corrupt', 'unsupported-template-version'],
      ...['template-for-another-item', 'data-sheet-missing', 'extra-sheet', 'extra-column'],
      ...['not-xlsx', 'file-too-large', 'source-too-large', 'source-unavailable', 'no-rows'],
      ...['too-many-rows', 'too-many-columns', 'too-many-sheets', 'too-many-cells'],
      // one row
      ...['self-record-refused', 'basis-required', 'duplicate-in-file', 'attachment-required'],
      ...['max-entries-reached', 'entry-ceiling-reached', 'account-ceiling-reached'],
      ...['participant-out-of-scope', 'item-out-of-scope', 'phase-closed', 'no-active-phase'],
      'permission-not-held',
      // one cell
      ...['required', 'missing', 'decimal-syntax', 'integer-syntax', 'integer-range'],
      ...['date-syntax', 'not-a-date', 'choice-unknown', 'boolean-syntax'],
      ...['out-of-range', 'out-of-material-range', 'too-long', 'too-short', 'pattern-mismatch'],
      ...['formula-not-allowed', 'percent-not-allowed', 'cell-too-long', 'cell-error'],
      'unreadable',
    ]
    for (const reason of reasons) expect(said(reason), reason).not.toMatch(OTHER)
    expect(said('determination-refused', 'recognition', { detail: '分值超出范围' })).toContain(
      '分值超出范围',
    )
    expect(said('something-new')).toMatch(OTHER)
    expect(said('something-new')).toContain('something-new')
  })
})
