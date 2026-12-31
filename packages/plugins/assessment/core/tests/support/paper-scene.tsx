import { page } from 'vitest/browser'
import {
  batch,
  officerItem,
  open as openPage,
  paper as whole,
  PAPER_ID,
  seat,
} from './question-page.tsx'

// A paper with groups in groups and a question of every standing, for what is
// said and done about the questions of a round without opening one.

export const MORAL = '88888888-8888-4888-8888-8888888888c1'
export const CADET = '88888888-8888-4888-8888-8888888888c2'
export const ARTS = '88888888-8888-4888-8888-8888888888c3'
export const questionId = (n: number) =>
  `66666666-6666-4666-8666-6666666666${String(n).padStart(2, '0')}`
export const BLOOD = questionId(1)
export const COACH = questionId(2)
export const FLAG = questionId(3)
export const TRIAL = questionId(4)
export const TALK = questionId(5)

export const group = (
  id: string,
  parentGroupId: string | null,
  name: string,
  cap: string | null,
  sortOrder = 0,
) => ({ id, parentGroupId, name, cap, floor: null, sortOrder, itemCount: 0 })
export const groups = [
  { ...whole, cap: '100' },
  group(MORAL, PAPER_ID, '品德行为表现', '15', 0),
  group(CADET, MORAL, '教官与国旗班', '3', 0),
  group(ARTS, PAPER_ID, '文体表现', '85', 1),
]
export const question = (id: string, title: string, scoreGroupId: string, over: object = {}) => ({
  ...officerItem(),
  id,
  title,
  scoreGroupId,
  maxEntries: 1,
  ...over,
})
export const questions = () => [
  question(BLOOD, '无偿献血', MORAL, { sortOrder: 0 }),
  question(TRIAL, '志愿服务时长（试行）', MORAL, {
    status: 'voided',
    voidReason: '与另一项重复',
    sortOrder: 1,
  }),
  question(COACH, '优秀学生教官', CADET, { sortOrder: 0 }),
  question(FLAG, '国旗班成员', CADET, { sortOrder: 1 }),
  question(TALK, '学术讲座', ARTS, { status: 'draft' }),
]

/** the page of them, in a round that is under way unless a case says otherwise */
export const openPaper = (had: Parameters<typeof openPage>[0] = {}) =>
  openPage({ groups, items: questions(), status: 'active', ...had })

export const roundName = batch().name
export const row = (id: string) => seat(`[role="row"][data-line="item:${id}"]`)
export const groupRow = (id: string) => seat(`[role="row"][data-line="${id}"]`)
export const contents = () => page.getByRole('navigation', { name: '项目配置' })
export const ways = (name: string) => page.getByRole('dialog', { name })
export const tab = (name: string) => page.getByRole('tab', { name: new RegExp(`^${name}`) })
export const dialog = (name: string | RegExp) => page.getByRole('dialog', { name })
/** the lines of the table as they stand, groups in brackets */
export const lines = () =>
  [...document.querySelectorAll<HTMLElement>('[data-testid="paper-table"] [data-line]')].map(
    (one) => {
      const name = one.querySelector('button[aria-haspopup]')?.textContent ?? ''
      return one.dataset['kind'] === 'group' ? `[${name}]` : name
    },
  )
/** what a line says in each of its cells */
export const cells = (at: { element: () => Element }) =>
  [...at.element().querySelectorAll('[role="cell"]')].map((one) => one.textContent)
