import { useState } from 'react'
import { Effect } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { ReviewFiles } from '../src/attachment/contexts.ts'
import {
  type ReviewBasisContext,
  reviewBasisSlot,
  type ReviewPieceContext,
  reviewPieceSlot,
} from '../src/surfaces.ts'
import {
  NO_HINTS,
  ago,
  available,
  batchOf,
  DAY,
  DEFAULT_VIEWPORT,
  entryId,
  FILES,
  historyOf,
  HOUR,
  openScene,
  otherOf,
  REASONS,
  reviewOf,
  roundId,
  type Scene,
  stage,
  timelineOf,
  waitingOf,
  withFiles,
} from './support/bench.tsx'
import { addressNow, apiError, READER_ID } from './support/screen.tsx'

// The bench a claim is judged on: where its parts stand at every width, what
// is read beside it, and what its keys do. What a decision says and where it
// goes is in review-judging.browser.test.tsx.

afterEach(() => page.viewport(DEFAULT_VIEWPORT.width, DEFAULT_VIEWPORT.height))

const title = () => page.getByRole('heading', { level: 1 })
const named = (name: string | RegExp) => page.getByRole('button', { name })
const boxOf = (testId: string) =>
  document.querySelector<HTMLElement>(`[data-testid="${testId}"]`)!.getBoundingClientRect()
/** a tab beside the claim, whatever count stands with its name */
const side = (face: string) =>
  page.getByTestId('bench-side').getByRole('tab', { name: new RegExp(`^${face}`) })

/** one line of the claim */
const field = (key: string) =>
  document.querySelector<HTMLElement>(`[data-testid="bench-fields"] [data-field="${key}"]`)!

const open = async (width: number, height: number, scene: Scene = {}) => {
  await page.viewport(width, height)
  const rendered = await openScene(scene)
  await expect.element(title()).toBeVisible()
  return rendered
}

describe('the bench on a desk', () => {
  it('says by its ring which steps are passed, and which one is to be judged', async () => {
    const [filed] = reviewOf().events
    await open(1440, 900, {
      reviews: [
        withFiles({
          chain: {
            route: 'normal',
            stageId: 'office',
            normal: [
              stage('class', 0, '班级审核'),
              stage('office', 1, '学院审核'),
              stage('panel', 2, '工作组审核'),
            ],
            escalation: [],
          },
          events: [filed!, { ...filed!, kind: 'approved', actorName: '王老师', at: ago(DAY) }],
        }),
      ],
    })
    const ring = document.querySelector('[data-testid="bench-title"]')!.parentElement!
      .parentElement!
    expect(
      [...ring.querySelectorAll<HTMLElement>('[data-tone]')].map((one) => one.dataset['tone']),
    ).toEqual(['settled', 'ink', 'ahead'])
    expect(ring.textContent).toContain('2/3')
  })

  it('stands the claim, its papers and what it is read against beside each other', async () => {
    await open(1440, 900, { reviews: [withFiles()] })
    // over it the question, the step and how long it waited: what it says is on its lines
    await expect.element(title()).toMatchTextContent('学科竞赛')
    await expect.element(page.getByTestId('bench-state')).toHaveTextContent('班级审核')
    await expect.element(page.getByTestId('bench-waits')).toMatchTextContent('已等待')
    const subject = field('subject')
    expect(subject.textContent).toContain('周予安')
    expect(subject.textContent).toContain('2023011047')
    expect(field('name').textContent).toContain('全国大学生数学竞赛')
    await expect.element(page.getByText('2026-01-01 至 2026-06-30').first()).toBeVisible()
    const filed = page.getByRole('region', { name: '申报内容' }).element().getBoundingClientRect()
    const [middle, rules] = [boxOf('bench-middle'), boxOf('bench-side')]
    expect(filed.right).toBeCloseTo(middle.left, 0)
    expect(middle.right).toBeCloseTo(rules.left, 0)
    expect(rules.right).toBeCloseTo(1440, 0)
    // one screenful: the parts scroll, never the window, and the four ways
    // it may leave are always in sight
    expect(document.documentElement.scrollHeight).toBe(900)
    const foot = boxOf('bench-acts')
    expect(foot.bottom).toBeCloseTo(900, 0)
    expect(filed.bottom).toBeLessThanOrEqual(foot.top + 1)
  })

  it('gives a claim without papers the room they would have taken', async () => {
    await open(1440, 900)
    expect(page.getByTestId('bench-middle').elements()).toHaveLength(0)
    const filed = page.getByRole('region', { name: '申报内容' }).element().getBoundingClientRect()
    expect(filed.right).toBeCloseTo(boxOf('bench-side').left, 0)
  })

  it('brings the rules out over the papers where there is no room beside them', async () => {
    await open(1100, 800, { reviews: [withFiles()] })
    const rules = page.getByTestId('bench-side')
    await expect.element(rules).not.toBeVisible()
    await named('评审依据').click()
    await expect.element(rules).toBeVisible()
    await expect.element(page.getByText('第十二条 学科竞赛获奖的，按级别计分。')).toBeVisible()
    // it lies over them: the papers keep the room they had
    expect(boxOf('bench-middle').right).toBeCloseTo(1100, 0)
    await userEvent.keyboard('{Escape}')
    await expect.element(rules).not.toBeVisible()
  })

  it('says what the claim is judged by, and the limits it stands under', async () => {
    await open(1440, 900)
    const rules = page.getByTestId('bench-basis')
    await expect.element(rules.getByText('每人 3 项，已通过 0 项')).toBeVisible()
    await expect.element(rules.getByText('竞赛与科研上限')).toBeVisible()
    await expect.element(rules.getByText('10.00 分')).toBeVisible()
    // a group without a limit says nothing
    await expect.element(rules.getByText('能力拓展上限')).not.toBeInTheDocument()
  })

  it('has what other plugins keep of it between the rule and the limits, and gives it the tab', async () => {
    const rows = Array.from({ length: 60 }, (_, n) => `第 ${String(n + 1)} 行`)
    function Kept({ context }: { context: ReviewBasisContext }) {
      const [paged, setPaged] = useState(false)
      return (
        <>
          {context.part({
            name: '另有规定',
            tools: (
              <button type="button" onClick={() => setPaged(true)}>
                全部规定
              </button>
            ),
            children: rows.map((row) => <p key={row}>{row}</p>),
          })}
          {paged &&
            context.page({
              name: '规定列表',
              note: '60 条',
              onBack: () => setPaged(false),
              children: rows.map((row) => <p key={row}>{`${row}全文`}</p>),
            })}
        </>
      )
    }
    await open(1440, 900, { slots: { [reviewBasisSlot.key]: Kept } })
    const rules = page.getByTestId('bench-basis')
    await expect.element(rules.getByRole('region', { name: '另有规定' })).toBeVisible()
    const above = (one: string, other: string) =>
      page.getByText(one, { exact: true }).element().getBoundingClientRect().top <
      page.getByText(other, { exact: true }).element().getBoundingClientRect().top
    expect(above('第十二条 学科竞赛获奖的，按级别计分。', '另有规定')).toBe(true)
    expect(above('第 60 行', '申报上限')).toBe(true)
    const tab = page.getByTestId('bench-side').getByRole('tabpanel').element()
    tab.scrollTop = 300
    page
      .getByRole('button', { name: '全部规定' })
      .element()
      .dispatchEvent(new MouseEvent('click', { bubbles: true }))
    // it begins at its beginning, and all that was there is out of the way
    await expect.element(page.getByRole('heading', { name: '规定列表' })).toBeVisible()
    await expect.element(page.getByText('第十二条 学科竞赛获奖的，按级别计分。')).not.toBeVisible()
    expect(tab.scrollTop).toBe(0)
    await expect.element(named('返回评审依据')).toHaveFocus()
    // the way back leads to where the reader was
    await userEvent.keyboard('{Escape}')
    await expect.element(page.getByRole('heading', { name: '规定列表' })).not.toBeInTheDocument()
    await expect.element(rules.getByRole('region', { name: '另有规定' })).toBeVisible()
    await expect.poll(() => tab.scrollTop).toBe(300)
  })

  it('opens what has to be read at length beside the papers, and leaves them where they were', async () => {
    function Kept({ context }: { context: ReviewBasisContext }) {
      const key = (id: string, name: string, says: string, sized: boolean) => (
        <button
          type="button"
          aria-pressed={context.opened === id}
          onClick={() => context.open({ key: id, name, sized })}
        >
          {says}
        </button>
      )
      return context.part({
        name: '另有规定',
        children: (
          <>
            {key('another/7', '培训管理办法', '第七条', true)}
            {key('another/list', '培训目录', '目录', false)}
          </>
        ),
      })
    }
    const Piece = ({ context }: { context: ReviewPieceContext }) => (
      <p>{`${context.piece} 的全文`}</p>
    )
    await open(1440, 900, {
      reviews: [withFiles()],
      slots: { [reviewBasisSlot.key]: Kept, [reviewPieceSlot.key]: Piece },
    })
    const clause = page.getByRole('button', { name: '第七条' })
    await clause.click()
    const middle = page.getByTestId('bench-middle')
    await expect.element(middle.getByText('another/7 的全文')).toBeVisible()
    await expect
      .element(middle.getByRole('tab', { name: '培训管理办法' }))
      .toHaveAttribute('aria-selected', 'true')
    await expect.element(clause).toHaveAttribute('aria-pressed', 'true')
    // the reader sizes it as they do the papers
    await userEvent.keyboard('+')
    await expect.element(named('恢复为 100%')).toHaveTextContent('150%')
    // another beside it, which has a size of its own
    await page.getByRole('button', { name: '目录' }).click()
    await expect.element(middle.getByText('another/list 的全文')).toBeVisible()
    await expect.element(middle.getByText('another/7 的全文')).not.toBeVisible()
    await expect.element(named('恢复为 100%')).not.toBeInTheDocument()
    await named('关闭「培训目录」').click()
    await clause.click()
    await userEvent.keyboard('{Escape}')
    await expect.element(middle.getByText('another/7 的全文')).not.toBeVisible()
    await expect.element(clause).toHaveAttribute('aria-pressed', 'false')
    await named('关闭「培训管理办法」').click()
    expect(middle.getByRole('tab').elements()).toHaveLength(1)
  })

  it('walks the run with its keys, and says where in it the claim stands', async () => {
    await open(1440, 900)
    const place = page.getByTestId('bench-place')
    await expect.element(place).toHaveAccessibleName('第 1 条，共 3 条')
    await expect.element(named('上一条')).toBeDisabled()
    await userEvent.keyboard('j')
    await expect.poll(addressNow).toContain(roundId(2))
    await expect.element(place).toHaveAccessibleName('第 2 条，共 3 条')
    await expect.element(page.getByText('李明').first()).toBeVisible()
    await userEvent.keyboard('k')
    await expect.poll(addressNow).toContain(roundId(1))
    // the pieces of the strip are the claims, the one on the bench the tallest
    const pieces = [...document.querySelectorAll('[data-testid="run-strip"] > span')]
    expect(pieces.map((piece) => piece.getAttribute('data-tone'))).toEqual([
      'here',
      'ahead',
      'ahead',
    ])
  })

  it('lists the run at a key, and goes to any of it', async () => {
    await open(1440, 900)
    await userEvent.keyboard('q')
    const list = page.getByRole('listbox', { name: '待审核列表' })
    await expect.element(list).toBeVisible()
    await expect.element(page.getByText('剩余 3 条')).toBeVisible()
    // opened on the one that is being judged, for the arrows to go on from
    await expect.element(list.getByRole('option', { selected: true })).toMatchTextContent('周予安')
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{Enter}')
    await expect.poll(addressNow).toContain(roundId(3))
    await expect.element(list).not.toBeInTheDocument()
    // the same key shuts it again
    await userEvent.keyboard('q')
    await expect.element(list).toBeVisible()
    await userEvent.keyboard('q')
    await expect.element(list).not.toBeInTheDocument()
  })

  it('goes back to the list as it was left', async () => {
    await open(1440, 900, {
      at: `/reviews/${roundId(1)}?run=${encodeURIComponent('q=数学&sort=-waited')}`,
    })
    await page.getByTestId('bench-back').click()
    await expect.poll(addressNow).toContain('/reviews?')
    const address = new URL(addressNow(), 'http://here')
    expect(address.searchParams.get('q')).toBe('数学')
    expect(address.searchParams.get('sort')).toBe('-waited')
  })

  it('keeps every list and key in the words of the page', async () => {
    await open(1440, 900, { locale: 'en-US' })
    await expect.element(named(/^Approve/)).toBeVisible()
    await userEvent.keyboard('?')
    await expect.element(page.getByText('Take back the last decision')).toBeVisible()
    expect(document.documentElement.scrollWidth).toBe(1440)
  })
})

describe('the papers of a claim', () => {
  it('numbers them through, and brings one into sight by its number', async () => {
    await open(1440, 900, { reviews: [withFiles()] })
    const papers = page.getByTestId('paper')
    await expect.poll(() => papers.elements().length).toBe(3)
    const pane = document.querySelector<HTMLElement>('[data-papers]')!
    // each a file of its own height, so there is somewhere to scroll to
    for (const paper of papers.elements()) (paper as HTMLElement).style.minHeight = '700px'
    await userEvent.keyboard('3')
    await expect.poll(() => pane.scrollTop).toBeGreaterThan(600)
    await expect.element(named('查看第 3 个文件')).toHaveAttribute('aria-current', 'true')
    // what came later says so, and what it was asked for with
    await expect.element(papers.nth(2)).toMatchTextContent('补充')
    await page.getByTestId('paper-key').first().click()
    await expect.poll(() => pane.scrollTop).toBeLessThan(100)
  })

  it('grows them, and gives them the whole bench, for one that has to be read closely', async () => {
    await open(1440, 900, { reviews: [withFiles()] })
    const papers = page.getByTestId('paper')
    const wide = () => papers.first().element().getBoundingClientRect().width
    const before = wide()
    await named('放大').click()
    await expect.element(page.getByRole('status').getByText('150%')).toBeVisible()
    expect(wide()).toBeCloseTo(before * 1.5, 0)
    await named('缩小').click()
    await userEvent.keyboard('f')
    expect(boxOf('bench-middle').left).toBeCloseTo(0, 0)
    expect(boxOf('bench-middle').width).toBeCloseTo(1440, 0)
    // the ways out of the claim stay where they were
    await expect.element(page.getByTestId('bench-acts')).toBeVisible()
    await userEvent.keyboard('{Escape}')
    expect(boxOf('bench-middle').left).toBeGreaterThan(400)
  })

  it('offers each to be downloaded from where the round may be read', async () => {
    await open(1440, 900, { reviews: [withFiles()], reader: READER_ID })
    const link = page.getByRole('link', { name: '下载「证明-one.txt」' })
    await expect
      .element(link)
      .toHaveAttribute(
        'href',
        ReviewFiles.at({ instanceId: roundId(1) }).contentUrl(
          FILES[0]!.id,
          `identity-${READER_ID}`,
        ),
      )
  })
})

describe('what somebody filed again', () => {
  const again = () => {
    const base = reviewOf()
    const review = reviewOf({
      roundNo: 2,
      revision: {
        ...base.revision,
        revisionNo: 2,
        payload: { name: '全国大学生数学竞赛', level: 'provincial' },
      },
    })
    const now = historyOf(review)
    const history = {
      ...now,
      revisions: [
        now.revisions[0]!,
        {
          ...now.revisions[0]!,
          id: 'version-1',
          revisionNo: 1,
          payload: { name: '全国大学生数学竞赛', level: 'national' },
        },
      ],
      rounds: [
        now.rounds[0]!,
        {
          ...now.rounds[0]!,
          id: roundId(9),
          roundNo: 1,
          revisionId: 'version-1',
          state: 'completed',
          outcome: 'rejected',
          submittedAt: ago(9 * DAY),
          completedAt: ago(8 * DAY),
          events: [
            {
              id: 'event-1',
              kind: 'rejected',
              route: 'normal' as const,
              stageId: 'class',
              actorId: 'someone',
              actorName: '张老师',
              byRound: false,
              reason: '申报内容与证明材料不一致',
              comment: '证书为省部级',
              suggestedPayload: null,
              at: ago(8 * DAY),
            },
          ],
        },
        {
          ...now.rounds[0]!,
          id: roundId(8),
          roundNo: 0,
          revisionId: 'version-1',
          state: 'completed',
          outcome: 'approved',
          submittedAt: ago(12 * DAY),
          completedAt: ago(11 * DAY),
          events: [
            {
              id: 'event-0',
              kind: 'approved',
              route: 'normal' as const,
              stageId: 'class',
              actorId: 'someone',
              actorName: '李老师',
              byRound: false,
              reason: null,
              comment: null,
              suggestedPayload: null,
              at: ago(11 * DAY),
            },
          ],
        },
      ],
      // told in the words the form had when it was determined
      recognitions: [
        {
          id: 'recognition-before',
          source: 'review' as const,
          entryRevisionId: 'version-1',
          reviewInstanceId: roundId(8),
          reviewEventId: 'event-0',
          fields: [
            {
              id: 'level',
              schema: {
                type: 'string',
                title: '当时的赛事级别',
                enum: ['national'],
                'x-qualy-enumLabels': { national: '国家级（旧）' },
              },
            },
          ],
          values: { level: 'national' },
          createdAt: ago(11 * DAY),
          actorName: '李老师',
          byPanel: false,
        },
      ],
    }
    return { reviews: [review], stubs: { getEntryHistory: () => Effect.succeed(history) } }
  }

  it('is told with why it came back, and read against the version before it', async () => {
    await open(1440, 900, again())
    // the reason is a line of the claim, before anything that was filed
    const why = field('why:again')
    expect(why.textContent).toContain('上一轮未通过')
    expect(why.textContent).toContain('申报内容与证明材料不一致：证书为省部级')
    const row = field('level')
    expect(row.dataset['changed']).toBe('true')
    expect(row.textContent).toContain('第 1 版为「国家级」')
    const versus = page.getByTestId('versus')
    await expect.element(versus).toMatchTextContent('对比第 1 版，1 处修改')
    // against nothing, at the key and at the choice
    await userEvent.keyboard('d')
    await expect.poll(() => row.dataset['changed']).toBeUndefined()
    await expect.element(versus).toHaveAttribute('data-versus', 'none')
    await versus.click()
    await page.getByRole('menuitem', { name: /第 1 版/ }).click()
    await expect.poll(() => row.dataset['changed']).toBe('true')
  })

  it.each([
    ['where there is no room for what stands beside it', 1100, 800],
    ['in the hand', 390, 844],
  ] as const)('says so %s', async (_where, width, height) => {
    await open(width, height, again())
    expect(field('why:again').textContent).toContain('申报内容与证明材料不一致：证书为省部级')
  })

  it('has the way it has come a press away from the rules', async () => {
    await open(1440, 900, again())
    await expect.element(side('评审依据')).toHaveAttribute('aria-selected', 'true')
    await userEvent.keyboard('b')
    await expect.element(side('审核过程')).toHaveAttribute('aria-selected', 'true')
    const course = page.getByTestId('bench-course')
    await expect.element(course.getByText('证书为省部级')).toBeVisible()
    // the round before this one stands open as well, and any older one is a line to press
    const older = course.getByRole('button', { name: /^第 0 轮/ })
    await expect.element(older).toHaveAttribute('aria-expanded', 'false')
    await older.click()
    // what it determined, by the names it had then
    await course.getByRole('button', { name: '认定结果' }).click()
    await expect.element(course.getByText('当时的赛事级别')).toBeVisible()
    await expect.element(course.getByText('国家级（旧）')).toBeVisible()
    await userEvent.keyboard('b')
    await expect.element(side('其他申报')).toHaveAttribute('aria-selected', 'true')
  })
})

describe('a claim handed on to be judged by others', () => {
  it('says who handed it on and why, and what every judge before said and determined', async () => {
    const at = ago(5 * HOUR)
    const review = reviewOf({
      chain: {
        route: 'escalation',
        stageId: 'office',
        normal: [stage('class', 0, '班级审核')],
        escalation: [
          stage('panel', 0, '学院评议', {
            opinions: [
              { who: '赵老师', decision: 'approve', reason: null, comment: '材料属实', at },
              { who: '钱老师', decision: 'reject', reason: null, comment: '级别存疑', at },
            ],
          }),
          stage('office', 1, '教务处'),
        ],
      },
      events: [
        {
          kind: 'escalated',
          actorId: 'a',
          actorName: '张老师',
          reason: '材料真实性存疑',
          comment: '请核实主办单位',
          suggestedPayload: null,
          at: ago(9 * HOUR),
        },
        {
          kind: 'opinion-approved',
          actorId: 'b',
          actorName: '赵老师',
          reason: null,
          comment: null,
          suggestedPayload: null,
          recognition: {
            fields: [{ id: 'level', schema: { type: 'string', title: '认定级别' } }],
            values: { level: '国家级' },
            reason: '证书落款为国家级主办单位',
          },
          at,
        },
      ],
    })
    const told = historyOf(review)
    const event = (over: object) => ({
      id: 'event',
      route: 'escalation' as const,
      stageId: 'panel',
      actorId: null,
      actorName: null,
      byRound: false,
      reason: null,
      comment: null,
      suggestedPayload: null,
      at,
      ...over,
    })
    await open(1440, 900, {
      reviews: [review],
      stubs: {
        getEntryHistory: () =>
          Effect.succeed({
            ...told,
            rounds: [
              {
                ...told.rounds[0]!,
                events: [
                  event({
                    id: 'raised',
                    kind: 'escalated',
                    route: 'normal',
                    stageId: 'class',
                    actorName: '张老师',
                    reason: '材料真实性存疑',
                    comment: '请核实主办单位',
                    at: ago(9 * HOUR),
                  }),
                  event({ id: 'opinion', kind: 'opinion-approved', actorName: '赵老师' }),
                ],
              },
            ],
          }),
      },
    })
    const why = field('why:raised').textContent
    expect(why).toContain('复核理由')
    expect(why).toContain('请核实主办单位')
    expect(why).toContain('由张老师提出，原因为「材料真实性存疑」。')
    // the way it came has each member's own word
    await side('审核过程').click()
    const votes = page.getByTestId('course-vote')
    await expect.poll(() => votes.elements().length).toBe(2)
    await expect.element(votes.nth(1)).toMatchTextContent('不同意通过')
    await expect.element(votes.nth(1)).toMatchTextContent('级别存疑')
    await page.getByTestId('bench-course').getByRole('button', { name: '认定结果' }).click()
    await expect.element(page.getByText('调整依据：证书落款为国家级主办单位')).toBeVisible()
  })
})

describe('what else the person handed in', () => {
  const others = [
    otherOf(1, { sameFile: true, batch: { id: 'before', name: '2025 秋季综测' } }),
    otherOf(2, { state: 'review', worth: null }),
  ]
  const shared = [{ attachmentId: FILES[0]!.id, entryId: others[0]!.entryId }]
  const filing = (n: number) => ({
    ...others[n - 1]!,
    form: {
      itemType: 'evidence',
      formConfig: {
        fields: [
          { key: 'what', type: 'text', label: '活动名称' },
          { key: 'proof', type: 'attachment', label: '获奖证书' },
          { key: 'photo', type: 'attachment', label: '活动照片' },
        ],
      },
    },
    payload: { what: others[n - 1]!.name[0]!.value, proof: [FILES[0]!.id], photo: [FILES[1]!.id] },
    note: null,
    later: [{ label: '公示名单', text: null, files: [FILES[2]!.id] }],
    files: [
      // as they were handed in, which is not the order of the fields
      { ...FILES[1]!, added: false, same: false },
      { ...FILES[0]!, added: false, same: true },
      { ...FILES[2]!, added: true, same: false },
    ],
  })
  const scene = (): Scene => ({
    batch: batchOf({ reviewReasons: REASONS }),
    reviews: [withFiles()],
    others,
    shared,
    stubs: {
      getOtherClaim: ({ params }: { params: { entryId: string } }) =>
        Effect.succeed({
          claim: filing(others.findIndex((one) => one.entryId === params.entryId) + 1),
        }),
    },
  })

  it('is listed with what became of it, and found by its words', async () => {
    await open(1440, 900, scene())
    await expect.element(side('其他申报')).toMatchTextContent('2')
    // the same file is said where nobody has to open the list for it
    await expect.element(side('其他申报').getByRole('img', { name: '疑似重复' })).toBeVisible()
    await side('其他申报').click()
    const rows = page.getByTestId('other-claim')
    await expect.poll(() => rows.elements().length).toBe(2)
    await expect.element(rows.first()).toMatchTextContent('2025 秋季综测')
    await expect.element(rows.first()).toMatchTextContent('2.00')
    await expect.element(rows.first()).toHaveAttribute('data-due', 'true')
    await expect.element(rows.first()).toMatchTextContent('文件相同')
    await expect.element(rows.nth(1)).toMatchTextContent('审核中')
    await page.getByRole('searchbox', { name: '搜索其他申报' }).fill('训练营2')
    await expect.poll(() => rows.elements().length).toBe(1)
    await page.getByRole('searchbox', { name: '搜索其他申报' }).fill('没有这一条')
    await expect.element(page.getByText('没有符合条件的申报')).toBeVisible()
  })

  it('is narrowed to where it was filed, and put in the order that is chosen from a list', async () => {
    const asked = vi.fn()
    await open(1440, 900, { ...scene(), onOthers: asked })
    await side('其他申报').click()
    const rows = page.getByTestId('other-claim')
    await expect.poll(() => rows.elements().length).toBe(2)
    const places = page.getByRole('group', { name: '申报范围' })
    // a place where nothing was filed is not offered
    expect(
      places
        .getByRole('button')
        .elements()
        .map((one) => one.textContent),
    ).toEqual(['全部 2', '其他项目 1', '其他批次 1'])
    await places.getByRole('button', { name: /^其他批次/ }).click()
    await expect.poll(() => rows.elements().length).toBe(1)
    await expect.element(rows.first()).toMatchTextContent('2025 秋季综测')
    // the key opens what there is to choose, and changes nothing by itself
    await page.getByTestId('others-order').click()
    expect(page.getByRole('menuitem').elements()).toHaveLength(2)
    expect(asked.mock.lastCall?.[0].order).toBeUndefined()
    await page.getByRole('menuitem', { name: '按提交时间' }).click()
    await expect.poll(() => asked.mock.lastCall?.[0].order).toBe('latest')
  })

  it('has what somebody says of it who looked before, and those before all the others', async () => {
    const repeat = (n: number, over: object) => ({
      claim: { ...others[n - 1]!, sameFile: false },
      note: null,
      numbers: [],
      says: 'series' as const,
      ...over,
    })
    await open(1440, 900, {
      ...scene(),
      shared: [],
      others: [{ ...others[0]!, sameFile: false }, others[1]!, otherOf(3, { batch: null })],
      hints: {
        ...NO_HINTS,
        compared: 3,
        repeats: [
          repeat(2, { says: 'same', note: '编号和日期相同', numbers: ['CX202501873'] }),
          repeat(1, { note: '同一赛事，年份不同' }),
        ],
      },
    })
    await side('其他申报').click()
    await expect.element(page.getByText('已比对 3 项申报')).toBeVisible()
    await expect.element(page.getByText('1 项疑似重复')).toBeVisible()
    const rows = page.getByTestId('other-claim')
    await expect.poll(() => rows.elements().length).toBe(3)
    expect(rows.elements().map((one) => one.getAttribute('data-due'))).toEqual(['true', null, null])
    await expect.element(rows.nth(1)).toMatchTextContent('同一赛事，年份不同')
    // over the score as well, from where it is read against this one
    await page.getByTestId('bench-hints').getByRole('button', { name: /疑似/ }).click()
    const table = page.getByTestId('other-compared')
    await expect.element(table.getByText('CX202501873').first()).toBeVisible()
    await expect.element(page.getByTestId('other-reader').getByText('编号和日期相同')).toBeVisible()
  })

  it('is read against this one line by line, and whole at a press', async () => {
    await open(1440, 900, scene())
    // straight from the file that came with both
    await named('该文件已用于另一条申报').click()
    const reader = page.getByTestId('other-reader')
    await expect.element(reader.getByText('与本次申报使用了相同的文件')).toBeVisible()
    const line = (name: string) =>
      reader.getByRole('row').filter({ has: page.getByRole('rowheader', { name, exact: true }) })
    await expect.element(line('测评批次')).toMatchTextContent('2026 春季综测2025 秋季综测')
    await expect.element(line('审核结果')).toMatchTextContent('审核中已通过')
    await expect.element(line('计分')).toMatchTextContent('3.002.00')
    // the papers of both beside each other; one of this claim leads back to it
    expect(reader.getByRole('button', { name: /^本次申报/ }).elements()).toHaveLength(FILES.length)
    await reader
      .getByRole('button', { name: /^本次申报/ })
      .nth(1)
      .click()
    await expect
      .element(page.getByRole('tab', { name: /^材料/ }))
      .toHaveAttribute('aria-selected', 'true')
    await page.getByRole('tab', { name: '数学建模训练营1' }).click()
    await page.getByRole('button', { name: '打开该申报' }).click()
    // by itself: every file under the field it answers
    const lies = () =>
      [...reader.element().querySelectorAll('[data-testid="paper"]')].map((paper) => [
        paper.getAttribute('data-paper'),
        ['获奖证书', '活动照片', '公示名单'].find((name) => paper.textContent.includes(name)),
      ])
    await expect.poll(lies).toEqual([
      ['1', '获奖证书'],
      ['2', '活动照片'],
      ['3', '公示名单'],
    ])
    await expect.element(reader.getByText('与本条材料相同')).toBeVisible()
    await page.getByRole('button', { name: '并列比较' }).click()
    await expect.element(page.getByTestId('other-compared')).toBeVisible()
  })

  it('opens beside the papers, which stay as they were', async () => {
    await open(1440, 900, { ...scene(), shared: [] })
    await side('其他申报').click()
    // one that has nothing to do with this claim is read by itself
    await page.getByTestId('other-claim').nth(1).click()
    const reader = page.getByTestId('other-reader')
    await expect.element(reader.getByText('数学建模训练营2')).toBeVisible()
    await expect.element(page.getByTestId('other-compared')).not.toBeInTheDocument()
    await page.getByRole('tab', { name: /^材料/ }).click()
    await expect.element(page.getByTestId('paper').first()).toBeVisible()
    await page.getByRole('tab', { name: '数学建模训练营2' }).click()
    await expect.element(reader).toBeVisible()
    await named('关闭「数学建模训练营2」').click()
    await expect.element(reader).not.toBeInTheDocument()
  })

  it('leads to all of them where a file came with several', async () => {
    const file = FILES[0]!.id
    await open(1440, 900, {
      ...scene(),
      shared: others.map(({ entryId }) => ({ attachmentId: file, entryId })),
    })
    await named('该文件已用于另外 2 条申报').click()
    await expect.element(side('其他申报')).toHaveAttribute('aria-selected', 'true')
  })

  it('is turned into a refusal that names it, where the reader finds it is the same thing again', async () => {
    await open(1440, 900, scene())
    await named('该文件已用于另一条申报').click()
    await page.getByTestId('refuse-duplicate').click()
    const refusing = page.getByRole('dialog', { name: '不通过' })
    await expect.element(refusing.getByRole('radio', { name: '与已有申报重复' })).toBeChecked()
    await expect
      .element(refusing.getByRole('textbox', { name: /^审核意见/ }))
      .toHaveValue(
        '与「2025 秋季综测」「创新实践」中的「数学建模训练营1」为同一活动，该申报已通过。',
      )
  })

  it('offers no such refusal where that is not among the reasons', async () => {
    await open(1440, 900, { ...scene(), batch: batchOf() })
    await named('该文件已用于另一条申报').click()
    await expect.element(page.getByTestId('other-reader')).toBeVisible()
    expect(page.getByTestId('refuse-duplicate').elements()).toHaveLength(0)
  })
})

describe('a claim that is not the reader’s to decide', () => {
  const closed = { canDecide: false, canCancelSupplement: false, canAnswerSupplement: false }

  it('says how it ended, and offers nothing to press', async () => {
    await open(1440, 900, {
      reviews: [
        reviewOf({
          state: 'completed',
          outcome: 'approved',
          completedAt: ago(HOUR),
          capabilities: closed,
        }),
      ],
    })
    await expect.element(page.getByTestId('bench-said')).toMatchTextContent('结果为通过')
    expect(page.getByTestId('bench-acts').elements()).toHaveLength(0)
    // a letter that would open a window opens none
    await userEvent.keyboard('a')
    expect(page.getByTestId('decision').elements()).toHaveLength(0)
  })

  it('has what came for an ask as fields after its own, each by what it was asked as', async () => {
    const [ask] = withFiles().supplements
    await open(1440, 900, {
      reviews: [
        withFiles({
          supplements: [
            {
              ...ask!,
              requirements: [
                ...ask!.requirements,
                { key: 'note', label: '补充说明', kind: 'text', required: false },
                { key: 'more', label: '其他材料', kind: 'file', required: false },
              ],
              response: {
                ...ask!.response!,
                payload: { list: [FILES[2]!.id], note: '名单第 3 页有本人姓名', more: [] },
              },
            },
          ],
        }),
      ],
    })
    await expect
      .element(page.getByTestId('bench-later'))
      .toMatchTextContent('补充要求：请上传公示名单截图')
    const field = (key: string) =>
      document.querySelector<HTMLElement>(`[data-field="${ask!.id}:${key}"]`)!
    expect(field('list').textContent).toContain('公示名单截图')
    // the file by the number it lies under among the papers
    expect(field('list').querySelector('[data-paper-key]')?.getAttribute('data-paper-key')).toBe(
      '3',
    )
    expect(field('note').textContent).toContain('名单第 3 页有本人姓名')
    expect(field('more').textContent).toContain('未上传文件')
  })

  it('says whom it waits for and until when, and lets the ask be taken back', async () => {
    const cancelled = vi.fn(() => Effect.succeed({ review: reviewOf() }))
    const due = new Date(Date.now() + 2 * DAY).toISOString()
    await open(1440, 900, {
      reviews: [
        withFiles({
          state: 'awaiting_supplement',
          capabilities: { ...closed, canCancelSupplement: true },
          supplements: [
            {
              ...withFiles().supplements[0]!,
              status: 'open',
              dueAt: due,
              answeredAt: null,
              response: null,
            },
          ],
        }),
      ],
      stubs: { cancelSupplement: cancelled },
    })
    const foot = page.getByTestId('bench-said')
    await expect.element(foot).toMatchTextContent('等待周予安补充材料')
    await expect.element(foot).toMatchTextContent('截止')
    // what is waited for stands among the fields already
    const waited = document.querySelector<HTMLElement>('[data-field$=":list"]')!
    expect(waited.textContent).toContain('公示名单截图')
    expect(waited.textContent).toContain('未提交')
    await foot.getByRole('button', { name: '撤回补充请求' }).click()
    const sure = page.getByRole('alertdialog')
    await expect.element(sure).toMatchTextContent('周予安')
    await sure.getByRole('button', { name: '撤回请求' }).click()
    await expect.poll(() => cancelled.mock.calls.length).toBe(1)
  })

  it('says at whose step it stands while judging is open, and when judging opens while it is not', async () => {
    const elsewhere = [reviewOf({ capabilities: closed })]
    const shown = await open(1440, 900, { reviews: elsewhere })
    await expect
      .element(page.getByTestId('bench-said'))
      .toMatchTextContent('当前由「班级审核」审核')
    await shown.unmount()
    await open(1440, 900, {
      reviews: elsewhere,
      stubs: { getTimeline: () => Effect.succeed(timelineOf({ reviewing: false })) },
    })
    await expect
      .element(page.getByTestId('bench-said'))
      .toMatchTextContent('本批次没有安排审核阶段')
  })

  it('stays up when it is lost mid-thought, says why, and offers the way on', async () => {
    let lost = false
    let wake: () => void = () => {}
    const { Stream, Queue } = await import('effect')
    const line = Effect.runSync(Queue.unbounded<{ kind: string }>())
    wake = () => Effect.runSync(Queue.offer(line, { kind: 'review-instance-changed' }))
    await open(1440, 900, {
      stubs: {
        watchBatch: () => Effect.succeed(Stream.fromQueue(line)),
        getReviewInstance: ({ params }: { params: { instanceId: string } }) =>
          lost && params.instanceId === roundId(1)
            ? Effect.fail(apiError('ASSESSMENT_REVIEW_NOT_FOUND'))
            : Effect.succeed({ review: reviewOf({ id: params.instanceId }) }),
      },
    })
    await userEvent.keyboard('r')
    await page.getByRole('textbox', { name: /^审核意见/ }).fill('证书缺少落款')
    lost = true
    wake()
    const notice = page.getByTestId('review-gone')
    await expect.element(notice).toBeVisible()
    // nothing may be decided any more, and the claim is still there to read
    await expect.poll(() => page.getByTestId('decision').elements().length).toBe(0)
    expect(page.getByTestId('bench-acts').elements()).toHaveLength(0)
    await expect.element(title()).toBeVisible()
    await notice.getByRole('button', { name: '继续审核下一条' }).click()
    await expect.poll(addressNow).toContain(roundId(2))
  })

  it('begins again at another step rather than deciding there with words for this one', async () => {
    const { Stream, Queue } = await import('effect')
    const line = Effect.runSync(Queue.unbounded<{ kind: string }>())
    let here = 'class'
    const decided = vi.fn(() => Effect.succeed({ review: reviewOf() }))
    const now = () =>
      reviewOf({
        chain: {
          route: 'normal',
          stageId: here,
          normal: [stage('class', 0, '班级审核'), stage('college', 1, '学院审核')],
          escalation: [],
        },
      })
    await open(1440, 900, {
      rows: [waitingOf(1)],
      stubs: {
        watchBatch: () => Effect.succeed(Stream.fromQueue(line)),
        getReviewInstance: () => Effect.succeed({ review: now() }),
        decideReview: decided,
      },
    })
    await userEvent.keyboard('a')
    await expect.element(page.getByRole('dialog', { name: '通过' })).toBeVisible()
    here = 'college'
    Effect.runSync(Queue.offer(line, { kind: 'review-instance-changed' }))
    await expect.element(page.getByTestId('bench-state')).toHaveTextContent('学院审核')
    await expect.element(page.getByText('该申报的审核环节已变化，请重新核对')).toBeVisible()
    expect(page.getByTestId('decision').elements()).toHaveLength(0)
    await userEvent.keyboard('a')
    await page.getByTestId('decide').click()
    await expect.poll(() => decided.mock.calls.length, { timeout: 9_000 }).toBe(1)
    expect(decided.mock.calls[0]).toMatchObject([
      { payload: { expectedStage: { route: 'normal', stageId: 'college' } } },
    ])
  }, 20_000)
})

describe('an address that names no claim', () => {
  it('says so where the bench would stand, and leads back to the list', async () => {
    await page.viewport(1440, 900)
    await openScene({
      stubs: {
        getReviewInstance: () => Effect.fail(apiError('ASSESSMENT_REVIEW_NOT_FOUND')),
      },
      at: `/reviews/${roundId(7)}?run=q%3Dx`,
    })
    await expect
      .element(page.getByTestId('review-failure'))
      .toHaveAttribute('data-state', 'missing')
    await page.getByRole('link', { name: '返回审核工作' }).click()
    await expect.poll(addressNow).toContain('/reviews?q=x')
  })

  it('does not ask about an address that cannot name one', async () => {
    await page.viewport(1440, 900)
    const asked = vi.fn(() => Effect.succeed({ review: reviewOf() }))
    await openScene({ stubs: { getReviewInstance: asked }, at: '/reviews/not-a-round' })
    await expect.element(page.getByTestId('review-failure')).toBeVisible()
    expect(asked).not.toHaveBeenCalled()
  })

  it('offers another try where the connection failed', async () => {
    await page.viewport(1440, 900)
    let down = true
    await openScene({
      stubs: {
        getReviewInstance: () =>
          down ? Effect.fail(apiError('BAD_REQUEST')) : Effect.succeed({ review: reviewOf() }),
      },
    })
    const failure = page.getByTestId('review-failure')
    await expect.element(failure).toBeVisible()
    down = false
    await failure.getByRole('button').first().click()
    await expect.element(title()).toBeVisible()
  })
})

describe('the bench in the hand', () => {
  it('takes turns with what stands beside the claim on a desk', async () => {
    await open(390, 844, { reviews: [withFiles()], others: [otherOf(1)] })
    const face = (name: string) => page.getByRole('tab', { name })
    await expect.element(face('申报内容')).toHaveAttribute('aria-selected', 'true')
    await expect.element(page.getByTestId('bench-fields')).toBeVisible()
    await face('评审依据').click()
    await expect.element(page.getByTestId('bench-basis')).toBeVisible()
    await face('审核过程').click()
    // the figures the head has no room for stand over the course
    await expect.element(page.getByTestId('bench-face').getByText(/已等待/)).toBeVisible()
    await face('其他申报').click()
    await expect.element(page.getByTestId('other-claim')).toBeVisible()
    expect(document.documentElement.scrollWidth).toBe(390)
  })

  it('keeps the four ways out at the foot, each a finger wide', async () => {
    await open(390, 667, {
      reviews: [withFiles({ actions: { ...reviewOf().actions, escalate: available } })],
    })
    const foot = page.getByTestId('bench-acts')
    const keys = foot
      .getByRole('button')
      .elements()
      .map((key) => key.getBoundingClientRect())
    expect(keys).toHaveLength(4)
    for (const key of keys) {
      expect(key.height).toBeGreaterThanOrEqual(44)
      expect(key.right).toBeLessThanOrEqual(390)
    }
    expect(foot.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(667)
    // whatever the claim holds, it scrolls between the head and the foot
    const face = page.getByTestId('bench-face').element()
    expect(face.getBoundingClientRect().bottom).toBeLessThanOrEqual(keys[0]!.top + 1)
  })

  it('brings the papers up from below, with what was filed under them', async () => {
    await open(390, 844, { reviews: [withFiles()] })
    await page.getByTestId('paper-cover').click()
    const sheet = page.getByRole('dialog', { name: '材料' })
    await expect.element(sheet).toBeVisible()
    await expect.poll(() => sheet.getByTestId('paper').elements().length).toBe(3)
    await expect.element(sheet.getByText('全国大学生数学竞赛')).toBeVisible()
    await sheet.getByRole('button', { name: '关闭' }).click()
    await expect.element(sheet).not.toBeInTheDocument()
  })

  it('reads another claim in a sheet, and refuses from it', async () => {
    const other = otherOf(1)
    await open(390, 844, {
      batch: batchOf({ reviewReasons: REASONS }),
      others: [other],
      stubs: {
        getOtherClaim: () =>
          Effect.succeed({
            claim: {
              ...other,
              form: { itemType: 'evidence', formConfig: { fields: [] } },
              payload: {},
              note: null,
              later: [],
              files: [],
            },
          }),
      },
    })
    await page.getByRole('tab', { name: '其他申报' }).click()
    await page.getByTestId('other-claim').click()
    const sheet = page.getByRole('dialog', { name: '数学建模训练营1' })
    await expect.element(sheet).toBeVisible()
    await sheet.getByRole('button', { name: '按重复申报处理' }).click()
    const refusing = page.getByRole('dialog', { name: '不通过' })
    await expect.element(refusing).toBeVisible()
    await expect.element(refusing.getByRole('radio', { name: '与已有申报重复' })).toBeChecked()
  })
})

describe('an act that may not be done now', () => {
  it('stands among the others and says why, at a press and at its key', async () => {
    await open(1440, 900)
    const raise = named(/^提请复核/)
    await expect.element(raise).toHaveAttribute('aria-disabled', 'true')
    await userEvent.hover(raise)
    const said = page.getByText('该项目未配置复核流程')
    await expect.element(said).toBeVisible()
    await userEvent.unhover(raise)
    await expect.poll(() => said.elements().length).toBe(0)
    ;(raise.element() as HTMLElement).click()
    await expect.element(said).toBeVisible()
    await userEvent.keyboard('e')
    await expect.poll(() => said.elements().length).toBe(2)
    expect(page.getByTestId('decision').elements()).toHaveLength(0)
  })
})

it('reads the claim after this one ahead of its turn', async () => {
  const read = vi.fn(({ params }: { params: { instanceId: string } }) =>
    Effect.succeed({ review: reviewOf({ id: params.instanceId, entryId: entryId(1) }) }),
  )
  await open(1440, 900, { stubs: { getReviewInstance: read } })
  await expect
    .poll(() => read.mock.calls.some(([asked]) => asked.params.instanceId === roundId(2)))
    .toBe(true)
})
