import type { ReactNode } from 'react'
import { Effect, Queue, Stream } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { TaskList } from '../src/client/desk/TaskList.tsx'
import { TaskKey, TaskRow } from '../src/client/desk/TaskRow.tsx'
import type { OverviewDto } from '../src/client/desk/tasks.ts'
import { clearsTheBar } from './support/bar.tsx'
import {
  ago,
  at,
  base,
  batch,
  CLAIMS,
  CONTEST,
  CULTURE,
  DESK,
  id,
  row,
  SERVICE,
  show,
  stage,
  STAGES,
  until,
} from './support/own-round.tsx'
import { addressNow, apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The round's front page: where it is, all that waits on the reader whatever
// they are in it, and what happened lately.

const tasks = () =>
  [...document.querySelectorAll('[data-testid="desk-tasks"] [data-task]')].map((one) =>
    one.getAttribute('data-task'),
  )
const task = (key: string) =>
  page.elementLocator(document.querySelector<HTMLElement>(`[data-task="${key}"]`)!)
const listed = (many: number) => until(() => expect(tasks()).toHaveLength(many))

const REVIEWER: NonNullable<OverviewDto['reviewer']> = {
  pendingCount: 12,
  steps: [
    {
      step: { label: '班级审核', nodeName: null, roleNames: [] },
      count: 12,
      items: [
        { title: '校园文化活动', count: 7 },
        { title: '志愿服务', count: 5 },
      ],
      itemCount: 2,
      waitingSince: ago(1, 14),
    },
  ],
  answered: [],
  judgedToday: 6,
}
const both = batch({ capabilities: { ...batch().capabilities, review: true } })

beforeEach(() => page.viewport(1440, 900))
afterEach(() => page.viewport(414, 896))

describe('a round that has not begun', () => {
  const runs = batch({
    status: 'draft',
    manageable: true,
    participantCount: 0,
    capabilities: { ...batch().capabilities, personal: false, manage: true },
  })
  const steps = () =>
    [...document.querySelectorAll('[data-testid="desk-setup"] [data-task]')].map((one) => [
      one.getAttribute('data-task'),
      one.getAttribute('data-done'),
    ])
  const alone = { participant: null, reviewer: null }

  it('tells whoever runs it what it still lacks, and leads to the page that makes it', async () => {
    await show(base, { round: runs, desk: alone, stages: [], items: [] })
    await until(() => expect(steps()).toHaveLength(4))
    expect(steps()).toEqual([
      ['people', 'false'],
      ['stages', 'false'],
      ['items', 'false'],
      ['begin', 'false'],
    ])
    // the first of them has the one strong key, and there is none to begin with
    const keys = () => task('begin').getByRole('button').elements()
    expect(keys()).toHaveLength(1)
    await expect
      .element(page.getByTestId('desk-setup').getByRole('img', { name: '已完成 0 项，共 3 项' }))
      .toBeVisible()
    // there is work to do, so it does not say that there is none
    expect(page.getByTestId('desk-clear').elements()).toHaveLength(0)
    await task('stages').getByRole('button').last().click()
    await until(() => expect(addressNow()).toContain('/phases'))
  })

  it('has what was written of it in full, and in a hand behind a key', async () => {
    const told = { ...runs, descriptionMd: '请各单位先核对名单。' }
    await show(base, { round: told, desk: alone, stages: [], items: [] })
    await expect.element(page.getByTestId('batch-note')).toMatchTextContent('请各单位先核对名单')
    await page.viewport(390, 844)
    await expect.element(page.getByTestId('batch-note')).not.toBeInTheDocument()
    await expect.element(page.getByRole('button', { name: '批次说明' })).toBeVisible()
  })

  it('goes through them as they are made, and then to where it is started', async () => {
    await show(base, { round: { ...runs, participantCount: 12 }, desk: alone })
    await until(() => expect(steps().filter(([, done]) => done === 'true')).toHaveLength(3))
    await expect.element(page.getByTestId('desk-setup')).toHaveAttribute('data-done', '3')
    await task('begin').getByRole('button').last().click()
    await until(() => expect(addressNow()).toContain('/phases'))
  })
})

describe('what waits on the reader', () => {
  it('lists what was asked, what came back and what was begun, and says when each runs out', async () => {
    await show(base)
    await listed(3)
    expect(tasks()).toEqual([
      `supplement:${CLAIMS.asked.id}`,
      `draft:${CLAIMS.draft.id}`,
      `revision:${CLAIMS.returned.id}`,
    ])
    const first = task(`supplement:${CLAIMS.asked.id}`).element().textContent ?? ''
    expect(first).toContain('校园歌手大赛')
    expect(first).toContain('请重新拍摄证书')
    expect(first).toMatch(/剩余 1[12] 小时/)
  })

  it('puts a reviewer’s pile among a participant’s own, and leads to it', async () => {
    await show(base, { round: both, desk: { ...DESK, reviewer: REVIEWER } })
    await listed(4)
    const pile = task('review:0')
    await expect.element(pile.getByText('12 条申报待审核')).toBeVisible()
    await expect
      .element(pile.getByText('校园文化活动 7 条，志愿服务 5 条，最久已等待 1 天 14 小时'))
      .toBeVisible()
    await expect
      .element(task(`draft:${CLAIMS.draft.id}`).getByText('志愿服务，本人申报'))
      .toBeVisible()
    await pile.getByRole('button', { name: '开始审核' }).click()
    await until(() => expect(addressNow()).toContain('/reviews'))
  })

  it('shows the five nearest of many, and the rest at a press', async () => {
    const many = Array.from({ length: 8 }, (_, n) => ({
      ...DESK.participant!.drafts[0]!,
      entryId: id('e1', n),
    }))
    await show(base, {
      desk: { participant: { unreadEntryIds: [], actions: [], drafts: many }, reviewer: null },
    })
    await listed(5)
    await page.getByRole('button', { name: '显示全部 8 项' }).click()
    await listed(8)
  })

  it('answers, writes on and gives up from the line itself', async () => {
    await show(base)
    await listed(3)
    await task(`supplement:${CLAIMS.asked.id}`).getByRole('button', { name: '补充材料' }).click()
    await expect.element(page.getByRole('dialog', { name: '补充审核所需材料' })).toBeVisible()
    await page.getByRole('dialog').getByRole('button', { name: '取消' }).click()
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
    await task(`draft:${CLAIMS.draft.id}`).getByRole('button', { name: '放弃' }).click()
    await expect.element(page.getByText('放弃「图书馆整理」？')).toBeVisible()
  })

  it('opens a claim over the page, and goes on through what the page shows', async () => {
    await show(base, {
      news: [row(1, 'review-approved', CLAIMS.settled, CONTEST)],
    })
    await listed(3)
    await task(`revision:${CLAIMS.returned.id}`)
      .getByRole('button', { name: /数学建模竞赛/ })
      .click()
    const sheet = page.getByTestId('claim-sheet')
    await expect.element(sheet.getByText('3 / 4', { exact: true })).toBeVisible()
    await sheet.getByRole('button', { name: '下一条' }).click()
    await expect.element(sheet.getByRole('heading', { name: /英语竞赛/ })).toBeVisible()
    // still the front page
    expect(addressNow()).not.toContain('my-entries')
  })

  it('follows what happens while it is open', async () => {
    let wake = (_kind: string) => {}
    let asked = false
    await show(base, {
      stubs: {
        watchBatch: () =>
          Effect.succeed(
            Stream.callback<{ kind: string }>((queue) =>
              Effect.sync(() => {
                wake = (kind) => void Queue.offerUnsafe(queue, { kind })
              }),
            ),
          ),
        getMyOverview: () =>
          Effect.succeed({
            participant: {
              unreadEntryIds: [],
              actions: asked ? DESK.participant!.actions : [],
              drafts: [],
            },
            reviewer: null,
          }),
      },
    })
    await expect.element(page.getByTestId('desk-clear')).toBeVisible()
    asked = true
    wake('entries-changed')
    await listed(2)
  })

  it('says so when nothing waits, and leads to the claims from the stage', async () => {
    const quiet = { participant: { unreadEntryIds: [], actions: [], drafts: [] }, reviewer: null }
    await show(base, { desk: quiet })
    await expect.element(page.getByTestId('desk-clear')).toBeVisible()
    await expect.element(page.getByText('当前阶段可以新建申报。')).toBeVisible()
    await page.getByRole('button', { name: '前往申报' }).click()
    await until(() => expect(addressNow()).toContain('/my-entries'))
  })

  it('counts what another part of the product has to say first, and then something waits', async () => {
    const pressed: string[] = []
    const now = Date.now()
    const list = (before: ReactNode) => (
      <TaskList
        tasks={[]}
        now={now}
        pending={false}
        busy={false}
        clear={{ says: null }}
        failed={null}
        onOpen={() => undefined}
        onAct={() => undefined}
        onDrop={() => undefined}
        before={before}
      />
    )
    await renderScreen({
      client: fakeClient({ app: { getManifest: () => Effect.succeed(emptyManifest()) } }),
      routes: [
        {
          path: '/',
          element: list(
            <TaskRow
              task="publication"
              mark={null}
              title="结果公示"
              where="公示"
              note={null}
              dueAt={now + 3 * 86_400_000}
              now={now}
              onOpen={() => pressed.push('open')}
              keys={
                <TaskKey strong onPress={() => pressed.push('act')}>
                  查看公示
                </TaskKey>
              }
            />,
          ),
        },
      ],
      route: '/',
    })
    await expect
      .element(page.getByTestId('desk-tasks').getByRole('heading', { name: '待办' }))
      .toBeVisible()
    await expect.element(page.getByText('1', { exact: true })).toBeVisible()
    await expect.element(page.getByTestId('desk-clear')).not.toBeVisible()
    await task('publication').getByRole('button', { name: '查看公示' }).click()
    await page.getByText('结果公示').click()
    expect(pressed).toEqual(['act', 'open'])
  })

  it('says from when what is written early can be handed in', async () => {
    const quiet = { participant: { unreadEntryIds: [], actions: [], drafts: [] }, reviewer: null }
    await show(base, {
      desk: quiet,
      stages: [
        stage('预填报', 'current', ago(30), { operations: ['assessment.entry.create'] }),
        stage('提交审核', 'future', at(40 * 86_400_000), { submitting: true }),
      ],
    })
    await expect.element(page.getByText(/可以提前填写申报，.+起可以提交。/)).toBeVisible()
  })

  it('lists what only an administrator can mend, and asks again for what could not be read', async () => {
    let failing = true
    const alerts = vi.fn(() =>
      failing
        ? Effect.fail(apiError('ACCESS_DENIED'))
        : Effect.succeed({
            groups: [
              {
                nodeId: id('d0', 1),
                nodeName: '软件 2301 班',
                roleIds: [],
                roleNames: ['班长'],
                waiting: 4,
                blockedReason: null,
              },
            ],
            blocked: { groupPage: 1, groupTotal: 1, pageSize: 20, waiting: 4, units: 1 },
            unreachable: { routes: [], cannotSubmit: 0, cannotAppeal: 0 },
          }),
    )
    await show(base, {
      round: batch({
        manageable: true,
        capabilities: { ...batch().capabilities, personal: false, manage: true },
      }),
      desk: { participant: null, reviewer: null },
      stubs: {
        reviewAlerts: alerts,
        countBesideRoster: () => Effect.succeed({ moved: 3, removed: 0 }),
        countAccess: () => Effect.succeed({ pending: 0 }),
      },
    })
    await listed(1)
    await expect.element(page.getByText('3 人的组织信息有变化')).toBeVisible()
    // the list is not all there is, and nothing says that nothing waits
    await expect.element(page.getByText('批次管理事项暂时无法读取')).toBeVisible()
    failing = false
    await page.getByRole('button', { name: '重试' }).click()
    await listed(2)
    const gap = task('admin-review-gap')
    await expect.element(gap.getByText('4 条申报暂无审核人')).toBeVisible()
    await expect.element(gap.getByText('软件 2301 班缺少班长')).toBeVisible()
    await gap.getByRole('button', { name: '任命审核人' }).click()
    await until(() => expect(addressNow()).toContain('/access?tab=duties&state=vacant'))
  })
})

describe('where the round is', () => {
  const now = () => page.getByTestId('stage-now')
  const side = () => page.getByTestId('time-side')
  const dial = () => side().getByTestId('stage-dial')

  it('says the stage in force, what may be done in it and what is left of it', async () => {
    await show(base)
    await expect
      .element(now().getByRole('heading', { level: 1, name: '材料填报 当前阶段' }))
      .toBeVisible()
    await expect.element(now().getByText('材料填报的说明')).toBeVisible()
    await expect.element(now().getByText('第 1 个阶段，共 4 个')).toBeVisible()
    await expect.element(page.getByTestId('stage-opens')).toMatchTextContent(/^本阶段可以新建申报/)
    await until(() =>
      expect(Number(dial().element().getAttribute('data-spent'))).toBeCloseTo(0.8, 1),
    )
    const stages = side().getByTestId('times-stages')
    expect(stages.element().querySelectorAll('li')).toHaveLength(4)
    expect(stages.element().querySelector('[aria-current="step"]')?.textContent).toMatch(
      /^材料填报剩余/,
    )
  })

  it('tells the time act by act instead, and keeps to it', async () => {
    await show(base)
    await expect.element(side().getByTestId('times-stages')).toBeVisible()
    await side().getByRole('button', { name: '按操作' }).click()
    await expect.element(side().getByTestId('times-stages')).not.toBeVisible()
    await expect.element(side().getByTestId('times-acts')).toBeVisible()
    expect(document.documentElement.dataset['uiFolded']).toContain('timetable-by-act')
    await side().getByRole('button', { name: '按阶段' }).click()
    await expect.element(side().getByTestId('times-acts')).not.toBeVisible()
  })

  it('leaves the column of the time to keys where the page has no room for it', async () => {
    await page.viewport(834, 1112)
    await show(base, { round: batch({ descriptionMd: '说明' }) })
    await listed(3)
    await expect.element(side()).not.toBeVisible()
    await expect.element(now().getByRole('button', { name: '时间安排' })).toBeVisible()
    await now().getByRole('button', { name: '批次说明' }).click()
    await expect.element(page.getByTestId('batch-note-whole')).toHaveTextContent('说明')
  })

  it('says whom and what a stage is for, where that is not everybody and everything', async () => {
    await show(base, {
      stages: [
        stage('补充提交', 'current', ago(1), {
          submitting: true,
          scope: {
            items: [{ id: SERVICE.id, title: '志愿服务' }] as never,
            participantsLimited: true,
            includesReader: false,
          },
        }),
        stage('公示', 'future', at(86_400_000)),
      ],
    })
    await expect
      .poll(() =>
        page
          .getByTestId('stage-only')
          .elements()
          .map((one) => one.textContent),
      )
      .toEqual(['仅开放：志愿服务', '本阶段不对您开放'])
  })

  it('says how long a stage without an end has been going on', async () => {
    await show(base, {
      stages: [stage('审核', 'current', ago(2, 5)), stage('公示', 'future', null)],
    })
    await expect
      .element(side().getByRole('img', { name: '审核，已进行 2 天 5 小时' }))
      .toBeVisible()
    expect(dial().element().getAttribute('data-spent')).toBe('')
  })

  it('says a round has not begun, and when it does', async () => {
    await show(base, { stages: [stage('填报', 'future', at(2 * 86_400_000))] })
    await expect.element(page.getByRole('heading', { level: 1, name: '尚未开始' })).toBeVisible()
    await expect.element(page.getByTestId('stage-dial')).not.toBeInTheDocument()
  })
})

describe('what happened lately', () => {
  const NEWS = [
    row(1, 'review-approved', CLAIMS.settled, CONTEST),
    row(5, 'review-rejected', CLAIMS.refused, CULTURE, {
      reason: '时间不在范围内',
      comment: '活动在下一学期举办',
    }),
  ]

  it('tells each result with what it came to, and marks the ones nobody has opened', async () => {
    const readAll = vi.fn((_request: unknown) => Effect.succeed({ ok: true as const }))
    let unread = true
    await show(base, {
      news: NEWS,
      stubs: {
        markMyEntriesRead: (request: unknown) => {
          unread = false
          return readAll(request)
        },
        getMyOverview: () =>
          Effect.succeed({
            ...DESK,
            participant: {
              ...DESK.participant!,
              unreadEntryIds: unread ? [CLAIMS.settled.id] : [],
            },
          }),
      },
    })
    const news = page.getByTestId('desk-news')
    await expect.element(news.getByText('审核通过，得分 1.50')).toBeVisible()
    await expect
      .element(news.getByText('审核未通过，时间不在范围内。活动在下一学期举办'))
      .toBeVisible()
    await expect.element(news.getByText('1 条未读')).toBeVisible()
    expect(document.querySelectorAll('[data-testid="desk-news"] [data-unread]')).toHaveLength(1)
    await news.getByRole('button', { name: '全部标为已读' }).click()
    await until(() => expect(readAll).toHaveBeenCalledOnce())
    await expect.element(news.getByText('1 条未读')).not.toBeInTheDocument()
    await expect.element(news.getByRole('button', { name: '全部标为已读' })).not.toBeInTheDocument()
  })

  it('leads to the record of everything that was done', async () => {
    await show(base, { news: NEWS })
    await page.getByRole('button', { name: '查看申报动态' }).click()
    await until(() => expect(addressNow()).toContain('/my-entries?open=log'))
  })

  it('tells a reviewer what they decided, with the way back only where there is one', async () => {
    await show(base, {
      round: both,
      desk: { ...DESK, reviewer: REVIEWER },
      judged: [
        row(1, 'supplement-requested', CLAIMS.asked, CULTURE, {
          perspective: 'reviewer',
          subjectName: '张颖炜',
          instanceId: id('70', 9),
          dueAt: at(86_400_000),
        }),
        row(2, 'review-stage-approved', CLAIMS.settled, CONTEST, {
          perspective: 'reviewer',
          subjectName: '孙宇',
        }),
      ],
    })
    const judged = page.getByTestId('desk-judged')
    await expect.element(judged.getByText('今天 6 条')).toBeVisible()
    await expect.element(judged.getByText(/^要求补充材料，.+ 截止$/)).toBeVisible()
    await expect.element(judged.getByRole('button', { name: /孙宇/ })).not.toBeInTheDocument()
    await judged.getByRole('button', { name: /张颖炜/ }).click()
    await until(() => expect(addressNow()).toContain(`/reviews/${id('70', 9)}`))
  })

  it('leads a reviewer to the record of what they decided', async () => {
    await show(base, {
      round: both,
      desk: { ...DESK, reviewer: REVIEWER },
      judged: [
        row(2, 'review-stage-approved', CLAIMS.settled, CONTEST, {
          perspective: 'reviewer',
          subjectName: '孙宇',
        }),
      ],
    })
    await page.getByRole('button', { name: '查看审核记录' }).click()
    await until(() => expect(addressNow()).toContain('/reviews?view=done'))
  })

  it('has no place for news where there is none, and none for a note nobody wrote', async () => {
    await show(base)
    await listed(3)
    await expect.element(page.getByTestId('desk-news')).not.toBeInTheDocument()
    await expect.element(page.getByTestId('batch-note')).not.toBeInTheDocument()
  })
})

describe('the note of the round', () => {
  const noted = (descriptionMd: string) => batch({ descriptionMd })

  it('is shown in its markup and never as html', async () => {
    await show(base, {
      round: noted(
        [
          '详见[通知](https://example.edu/notice.pdf)',
          '',
          '- 请带**学生证**',
          '- <b>不加粗</b>',
          '',
          '[点我](javascript:alert(1)) ![海报](https://example.edu/p.png)',
        ].join('\n'),
      ),
    })
    const note = page.getByTestId('batch-note')
    await until(() => expect(note.element().querySelectorAll('li')).toHaveLength(2))
    const body = note.element()
    expect(body.querySelector('strong')?.textContent).toBe('学生证')
    expect(body.querySelector('b, img, script')).toBeNull()
    expect(body.textContent).toContain('[点我](javascript:alert(1))')
    const links = [...body.querySelectorAll('a')]
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      'https://example.edu/notice.pdf',
    ])
    expect(links[0]!.getAttribute('rel')).toBe('noopener noreferrer')
    await expect.element(note.getByRole('button')).not.toBeInTheDocument()
  })

  it('folds a long one to a few lines, and shows the whole in its place', async () => {
    await show(base, {
      round: noted(
        Array.from({ length: 30 }, (_, n) => `第 ${String(n + 1)} 条说明。`).join('\n\n'),
      ),
    })
    const note = page.getByTestId('batch-note')
    const tall = () => note.element().querySelector('[data-long]')!.getBoundingClientRect().height
    const more = note.getByRole('button', { name: '查看全部' })
    await expect.element(more).toBeVisible()
    expect(tall()).toBeLessThanOrEqual(180)
    await more.click()
    await until(() => expect(tall()).toBeGreaterThan(400))
    await note.getByRole('button', { name: '收起' }).click()
    await until(() => expect(tall()).toBeLessThanOrEqual(180))
  })
})

describe('in the hand', () => {
  const now = () => page.getByTestId('stage-now')
  beforeEach(() => page.viewport(390, 844))

  it('keeps every key a finger wide and the page as wide as the window', async () => {
    await show(base, {
      news: [row(1, 'review-approved', CLAIMS.settled, CONTEST)],
      round: batch({ descriptionMd: '说明' }),
    })
    await listed(3)
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390)
    for (const key of document.querySelectorAll('[data-testid="desk-tasks"] [data-task] button')) {
      const { height } = key.getBoundingClientRect()
      expect(height).toBeGreaterThanOrEqual(44)
    }
    for (const name of ['时间安排', '批次说明', '前往申报'])
      expect(
        now().getByRole('button', { name }).last().element().getBoundingClientRect().height,
      ).toBeGreaterThanOrEqual(44)
    await now().getByRole('button', { name: '批次说明' }).click()
    await expect.element(page.getByTestId('batch-note-whole')).toBeVisible()
  })

  it('lets its last line scroll clear of the bar at the foot of the screen', async () => {
    await show(base, { news: [row(1, 'review-approved', CLAIMS.settled, CONTEST)] })
    await listed(3)
    await clearsTheBar(page.getByTestId('page-shell').element(), () =>
      page.getByRole('button', { name: '查看申报动态' }).element(),
    )
  })
})

it('has nothing of the claims for whoever files none', async () => {
  const asked = vi.fn(() => Effect.fail(apiError('ASSESSMENT_PARTICIPANT_NOT_FOUND')))
  await show(base, {
    round: batch({ capabilities: { ...batch().capabilities, personal: false, review: true } }),
    desk: { participant: null, reviewer: REVIEWER },
    stubs: { listMyEntries: asked, getMyResult: asked, listMyCourses: asked },
  })
  await listed(1)
  await expect.element(page.getByText('尚无审核记录')).toBeVisible()
  // nor a way to a list with nothing in it
  await expect.element(page.getByRole('button', { name: '查看审核记录' })).not.toBeInTheDocument()
  expect(asked).not.toHaveBeenCalled()
  expect(SERVICE.maxEntries).toBeNull()
  expect(STAGES).toHaveLength(4)
})
