import { Effect } from 'effect'
import { afterEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { BatchLocalTime, BatchZone } from '../src/client/batch/BatchZone.tsx'
import { type FlowEntry, stagesOf } from '../src/client/batch/flow.ts'
import { ActList, StageList } from '../src/client/times/Lists.tsx'
import type { TimesMode } from '../src/client/times/open.ts'
import { scaleOf } from '../src/client/times/scale.ts'
import { useStand } from '../src/client/times/stand.ts'
import TimesWindow from '../src/client/times/TimesWindow.tsx'
import type { PhaseGatedCode } from '../src/permission-codes.ts'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The timetable of a round, stage by stage and act by act, and its times
// beside the reader's own.

const DAY = 86_400_000
const FILING: readonly PhaseGatedCode[] = [
  'assessment.entry.create',
  'assessment.entry.edit',
  'assessment.entry.submit',
]

/** written until yesterday, handed in for two days more, and both again for one item */
const round = (): readonly FlowEntry[] => {
  const stage = (
    displayName: string,
    status: FlowEntry['status'],
    days: number | null,
    operations: readonly PhaseGatedCode[],
    scope?: FlowEntry['scope'],
  ): FlowEntry => ({
    displayName,
    status,
    description: `${displayName}的说明`,
    entryNote: days === null ? '申诉处理完毕后归档' : '',
    entry:
      days === null
        ? { kind: 'pending', at: null }
        : {
            kind: status === 'future' ? 'planned' : 'entered',
            at: new Date(Date.now() + days * DAY).toISOString(),
          },
    operations,
    ...(scope === undefined ? {} : { scope }),
  })
  return [
    stage('申报登记', 'ended', -9, FILING),
    stage('材料完善', 'current', -1, ['assessment.entry.submit']),
    stage('班级初审', 'future', 2.05, []),
    stage('补充填报', 'future', 5, FILING, {
      items: [{ id: '1', title: '学科竞赛' }],
      participantsLimited: false,
    }),
    stage('结果公示', 'future', 8, ['assessment.entry.appeal'], {
      items: null,
      participantsLimited: true,
      includesReader: true,
    }),
    stage('归档', 'future', null, []),
  ]
}

function Times({ asked }: { asked: TimesMode }) {
  const stages = stagesOf(round())
  const stand = useStand(stages, 'active')
  return <TimesWindow open asked={asked} stages={stages} stand={stand} onClose={() => undefined} />
}
function Side({ of }: { of: 'stages' | 'acts' }) {
  const stages = stagesOf(round())
  const stand = useStand(stages, 'active')
  return of === 'stages' ? (
    <StageList stages={stages} stand={stand} />
  ) : (
    <ActList stages={stages} scale={scaleOf(stages, stand.now, 34)} now={stand.now} />
  )
}
const show = (children: React.ReactNode) =>
  renderScreen({
    client: fakeClient({ app: { getManifest: () => Effect.succeed(emptyManifest()) } }),
    children: <BatchZone zone="Asia/Shanghai">{children}</BatchZone>,
  })

afterEach(() => page.viewport(1280, 800))

describe('the whole timetable', () => {
  it('says of every stage when it runs, what was written of it, whom it is for and what it opens', async () => {
    await show(<Times asked="stage" />)
    const rows = page.getByTestId('times-table').getByRole('listitem')
    const row = (name: string) =>
      [...document.querySelectorAll<HTMLElement>('[data-testid="times-table"] > li')].find(
        (one) => one.querySelector('h3')?.textContent === name,
      )!
    await expect.element(rows.first()).toBeInTheDocument()
    const acts = (name: string) =>
      [...row(name).querySelectorAll<HTMLElement>('[data-act]')].map((one) => one.dataset['act'])
    expect(acts('申报登记')).toEqual(FILING)
    expect(acts('班级初审')).toEqual([])
    expect(row('材料完善').getAttribute('aria-current')).toBe('step')
    expect(row('材料完善').textContent).toContain('材料完善的说明')
    expect(row('补充填报').querySelector('[data-scope]')?.textContent).toBe('仅开放：学科竞赛')
    expect(row('结果公示').querySelector('[data-scope]')?.textContent).toBe('本阶段对你开放')
    expect(row('归档').textContent).toContain('申诉处理完毕后归档')
  })

  it('says of every act what is now and what comes, over the same days', async () => {
    await show(<Times asked="act" />)
    const act = (code: PhaseGatedCode) =>
      page.getByTestId('times-matrix').element().querySelector<HTMLElement>(`[data-act="${code}"]`)!
    await expect.element(page.getByTestId('times-matrix')).toBeVisible()
    const create = act('assessment.entry.create')
    expect(create.dataset['kind']).toBe('shut')
    expect(create.textContent).toMatch(/已截止.*再次开放仅学科竞赛/)
    const submit = act('assessment.entry.submit')
    expect(submit.dataset['kind']).toBe('open')
    expect(submit.textContent).toMatch(/剩余 2 天.*截止.*再次开放/)
    expect(act('assessment.entry.appeal').dataset['kind']).toBe('ahead')
    // every strip has as many pieces, so what stands under one another is one day
    const strips = [
      ...document.querySelectorAll('[data-slot="act-strip"], [data-slot="round-strip"]'),
    ]
    expect(new Set(strips.map((strip) => strip.childElementCount)).size).toBe(1)
    const tones = [...submit.querySelectorAll<HTMLElement>('[data-tone]')].map(
      (piece) => piece.dataset['tone'],
    )
    expect([...new Set(tones)]).toEqual(['past', 'now', 'ahead', 'part'])
  })

  it('opens at the stage in force, and on a phone leaves the page it came from in sight', async () => {
    await page.viewport(390, 844)
    await show(<Times asked="stage" />)
    const sheet = page.getByRole('dialog', { name: '时间安排' })
    await expect.element(sheet).toBeVisible()
    const body = page.getByTestId('times-body')
    await expect.poll(() => body.element().scrollTop).toBeGreaterThan(0)
    const here = document.querySelector('[data-testid="times-table"] [aria-current]')!
    expect(
      Math.abs(here.getBoundingClientRect().top - body.element().getBoundingClientRect().top),
    ).toBeLessThan(3)
    // as tall as any other window from below, which leaves a strip of the page
    expect(sheet.element().getBoundingClientRect().top).toBeGreaterThan(60)
    expect(body.element().scrollWidth).toBeLessThanOrEqual(390)
    // nothing in it is pressed: the keys stop at it, and move it
    sheet.getByRole('button', { name: '按操作' }).element().focus()
    await userEvent.tab()
    expect(document.activeElement).toBe(body.element())
    await userEvent.keyboard('{Home}')
    await expect.poll(() => body.element().scrollTop).toBe(0)
  })
})

describe('the timetable in a column', () => {
  it('names the stages with what is left of each, and folds what is far ahead', async () => {
    await show(<Side of="stages" />)
    const list = page.getByTestId('times-stages')
    await expect
      .element(list.getByRole('listitem').nth(1))
      .toHaveTextContent('材料完善剩余 2 天 1 小时')
    await expect.element(list.getByRole('listitem').first()).toHaveTextContent('申报登记已结束')
    await expect.element(list.getByRole('listitem').last()).toHaveTextContent('归档时间待定')
  })

  it('puts acts open at the same times into one line', async () => {
    await show(<Side of="acts" />)
    const rows = page.getByTestId('times-acts').getByRole('listitem')
    await expect.element(rows.first()).toMatchTextContent('新建申报、修改草稿已截止')
    expect(rows.elements()).toHaveLength(3)
  })
})

describe('a time of the round beside the reader’s own', () => {
  it('keeps each local time endpoint on its own line with balanced padding', async () => {
    await page.viewport(320, 800)
    await renderScreen({
      client: fakeClient({ app: { getManifest: () => Effect.succeed(emptyManifest()) } }),
      children: (
        <BatchLocalTime
          zone="UTC"
          at="2026-09-09T16:00:00.000Z"
          until={Date.parse('2026-09-30T16:00:00.000Z')}
        >
          9月9日 16:00 – 9月30日 16:00
        </BatchLocalTime>
      ),
    })
    await page.getByText('9月9日 16:00 – 9月30日 16:00').hover()
    const tip = page.getByRole('tooltip')
    await expect
      .element(tip)
      .toHaveTextContent('本地时间：2026年9月10日 00:00 至 2026年10月1日 00:00')
    const box = tip.element()
    const endpoint = (label: string) => {
      const range = document.createRange()
      range.selectNodeContents(tip.getByText(label, { exact: true }).element())
      expect(range.getClientRects().length).toBe(1)
      return range.getBoundingClientRect()
    }
    const start = endpoint('本地时间：2026年9月10日 00:00')
    const end = endpoint('至 2026年10月1日 00:00')
    expect(start.bottom).toBeLessThanOrEqual(end.top)
    expect(box.scrollWidth).toBeLessThanOrEqual(box.clientWidth + 1)
    const bounds = box.getBoundingClientRect()
    for (const words of [start, end]) {
      const left = words.left - bounds.left
      const right = bounds.right - words.right
      expect(Math.min(left, right)).toBeGreaterThan(0)
      expect(Math.abs(left - right)).toBeLessThan(2)
    }
  })
})
