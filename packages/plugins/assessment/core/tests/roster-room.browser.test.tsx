import { Effect } from 'effect'
import { describe, expect, it, vi } from 'vitest'
import { commands, page, userEvent } from 'vitest/browser'
import { ParticipantRosterSkeleton } from '../src/client/result/ParticipantRosterSkeleton.tsx'
import {
  BATCH_ID,
  COLLEGE,
  EVERYONE,
  id,
  NONE,
  open,
  pageOf,
  person,
  type Request,
  rows,
} from './support/roster-pages.tsx'
import { addressNow, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The room the list gives its rows, from its first paint on.

// The roster is a page people work down, so the room it has goes to the
// people: the waiting column is as wide as what it says, a unit is named
// from its own end, and the tree beside the list folds away on request.
describe('the room the roster gives its rows', () => {
  it('keeps the notice in the main footer for empty and single-result filters', async () => {
    await page.viewport(1440, 900)
    try {
      await open(
        {
          listParticipantAccounts: (request: Request) =>
            pageOf(
              request,
              request.query?.['q'] === 'none'
                ? []
                : request.query?.['q'] === 'one'
                  ? [person(1)]
                  : EVERYONE,
            ),
          listParticipantPlacements: () =>
            Effect.succeed({ items: [], nextCursor: null, changedTotal: 1, unavailableTotal: 0 }),
        },
        undefined,
        1216,
        'zh-CN',
        {},
        112,
      )
      await expect.element(rows().first()).toBeVisible()
      const checkDock = () => {
        const notice = page.getByTestId('placement-notice').element().getBoundingClientRect()
        const main = page
          .getByTestId('roster-heading')
          .element()
          .parentElement!.getBoundingClientRect()
        expect(Math.abs(notice.left + notice.width / 2 - main.left - main.width / 2)).toBeLessThan(
          1,
        )
        expect(notice.top).toBeGreaterThan(700)
        expect(notice.bottom).toBeLessThan(900)
        expect(
          page
            .getByTestId('roster')
            .element()
            .contains(page.getByTestId('placement-notice').element()),
        ).toBe(false)
      }
      checkDock()
      const search = page.getByRole('searchbox', { name: '按姓名或学工号搜索' })
      await search.fill('none')
      await expect.element(page.getByText('没有符合条件的参评人员')).toBeVisible()
      expect(
        page.getByTestId('roster').element().querySelector('[data-slot="empty-icon"] svg'),
      ).not.toBeNull()
      checkDock()
      await search.fill('one')
      await expect.poll(() => rows().elements().length).toBe(1)
      const pager = page.getByTestId('roster-pager').element()
      expect(pager.getBoundingClientRect().height).toBeLessThanOrEqual(32)
      expect(
        pager.closest('[data-slot="card-foot"]')?.getBoundingClientRect().height ?? 44,
      ).toBeLessThanOrEqual(48)
      checkDock()
    } finally {
      await page.viewport(1280, 800)
    }
  })
  const SCHOOL = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa10'
  const GRADE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa11'
  const MAJOR = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa12'
  const DEEP = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa13'
  const deepUnits = () =>
    Effect.succeed({
      units: [
        { id: SCHOOL, name: '示例大学', parentId: null },
        { id: COLLEGE, name: '计算机与软件学院', parentId: SCHOOL },
        { id: GRADE, name: '2023级', parentId: COLLEGE },
        { id: MAJOR, name: '计算机科学与技术', parentId: GRADE },
        { id: DEEP, name: '计算机科学与技术2023级1班', parentId: MAJOR },
      ],
      userTypes: [],
    })
  const deep = (n: number, over: Record<string, unknown> = {}) =>
    person(n, {
      anchorLineage: [DEEP, MAJOR, GRADE, COLLEGE, SCHOOL].map((nodeId) => ({
        nodeId,
        nodeTypeId: 'unit',
      })),
      ...over,
    })
  /** the waiting cell's own width, which is its column's */
  const waitingWidth = () =>
    page.getByTestId('participant-filings').first().element().parentElement!.getBoundingClientRect()
      .width
  it('says nothing waits with a dash a reader can hear in a compact column', async () => {
    await open({
      listRosterUnits: deepUnits,
      listParticipantAccounts: (request: Request) => pageOf(request, [deep(1), deep(2)]),
    })
    const quiet = page.getByTestId('participant-filings').first()
    await expect.element(quiet).toHaveAttribute('data-waiting', 'none')
    // the dash is drawn for the eye; a reader hears words in its place
    const dash = quiet.element().querySelector('[aria-hidden="true"]')!
    expect(dash).not.toBeNull()
    expect((quiet.element().textContent ?? '').replace(dash.textContent ?? '', '').trim()).not.toBe(
      '',
    )
    // At a narrow table width the same track is used whether or not a row is busy.
    expect(quiet.element().getBoundingClientRect().width).toBeGreaterThan(64)
  })

  it('keeps five waiting columns when turning from a quiet page to a busy one', async () => {
    await page.viewport(1920, 1000)
    try {
      await open(
        {
          listParticipantAccounts: (request: Request) =>
            pageOf(request, [
              ...EVERYONE.slice(0, 20),
              person(21, { filings: { ...NONE, inReview: 2 } }),
            ]),
        },
        undefined,
        1920 - 224,
      )
      const cells = () =>
        Array.from(
          page.getByTestId('participant-filings').first().element().querySelectorAll('[data-kind]'),
        )
      const positions = () =>
        cells().map(
          (cell) => cell.getBoundingClientRect().left + cell.getBoundingClientRect().width / 2,
        )
      await expect.element(rows().first()).toHaveAttribute('data-participant', id(1))
      expect(cells().map((cell) => cell.textContent)).toEqual(['—', '—', '—', '—', '—'])
      const before = positions()
      expect(new Set(before).size).toBe(5)
      await page.getByTestId('roster-pager').getByRole('button', { name: '2' }).click()
      await expect.element(rows().first()).toHaveAttribute('data-participant', id(21))
      expect(cells().map((cell) => cell.textContent)).toEqual(['2', '—', '—', '—', '—'])
      expect(positions()).toEqual(before)
    } finally {
      await page.viewport(1280, 800)
    }
  })

  it.each([0, 112])('keeps the unit card inside a scrollport starting at %i px', async (offset) => {
    await page.viewport(1440, 900)
    try {
      await open({ listRosterUnits: deepUnits }, undefined, 1440 - 224, 'zh-CN', {}, offset)
      const card = page.getByTestId('roster-unit-tree')
      await expect.element(card).toBeVisible()
      const bottom = () => card.element().getBoundingClientRect().bottom
      await expect.poll(bottom).toBeCloseTo(884, 0)
      await expect.element(rows().first()).toBeVisible()
      const scroller = page.getByTestId('roster-page-scroll').element()
      scroller.scrollTop = 200
      await expect.poll(() => scroller.scrollTop).toBeGreaterThan(100)
      await expect
        .poll(() => card.element().getBoundingClientRect().top)
        .toBeCloseTo(offset + 12, 0)
      await expect.poll(bottom).toBeCloseTo(884, 0)
      const treeScroll = page.getByTestId('roster-unit-scroll').element()
      expect(treeScroll.getBoundingClientRect().bottom).toBeLessThanOrEqual(bottom() + 0.5)
      // The last branch remains reachable after the page has moved.
      await card.getByRole('button', { name: '计算机科学与技术2023级1班', exact: true }).click()
      await expect.poll(() => addressNow()).toContain(`list-unit=${DEEP}`)
    } finally {
      await page.viewport(1280, 800)
    }
  })

  it.each([false, true])(
    'reserves the page footer after the tree and roster with organization warning %s',
    async (warning) => {
      await page.viewport(1440, 900)
      try {
        await open(
          {
            listRosterUnits: deepUnits,
            listParticipantPlacements: () =>
              Effect.succeed({
                items: [],
                nextCursor: null,
                changedTotal: warning ? 2 : 0,
                unavailableTotal: 0,
              }),
          },
          undefined,
          1440 - 224,
          'zh-CN',
          {},
          112,
        )
        await expect.element(rows().last()).toBeVisible()
        const card = page.getByTestId('roster').element()
        const tree = page.getByTestId('roster-unit-tree').element()
        const scroller = page.getByTestId('roster-page-scroll').element()
        if (warning) await expect.element(page.getByTestId('placement-notice')).toBeVisible()
        const end = () => {
          scroller.scrollTop = scroller.scrollHeight
          return scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop
        }
        await expect.poll(end).toBeLessThanOrEqual(1)
        // scrollTop rounds to physical pixels while row heights may end
        // on a half pixel, so compare the two visible edges to that precision.
        await expect
          .poll(() =>
            Math.abs(
              card.getBoundingClientRect().bottom -
                (warning
                  ? document
                      .querySelector('[data-slot="page-notice-space"]')!
                      .getBoundingClientRect().top - 12
                  : 884),
            ),
          )
          .toBeLessThanOrEqual(0.5)
        await expect
          .poll(() =>
            Math.abs(
              tree.getBoundingClientRect().bottom -
                (warning
                  ? document
                      .querySelector('[data-slot="page-notice-space"]')!
                      .getBoundingClientRect().top - 12
                  : 884),
            ),
          )
          .toBeLessThanOrEqual(0.5)
        const last = rows().last().element().getBoundingClientRect()
        const pager = page.getByTestId('roster-pager').element().getBoundingClientRect()
        expect(last.bottom).toBeLessThanOrEqual(pager.top)
        expect(pager.top - last.bottom).toBeLessThanOrEqual(24)
        expect(pager.bottom).toBeLessThanOrEqual(884)
        const placement = page.getByTestId('placement-notice')
        const checkNotice = () => {
          const notice = placement.element().getBoundingClientRect()
          const bounds = page
            .getByTestId('roster-heading')
            .element()
            .parentElement!.getBoundingClientRect()
          const space = document
            .querySelector('[data-slot="page-notice-space"]')!
            .getBoundingClientRect()
          expect(notice.left).toBeGreaterThanOrEqual(bounds.left)
          expect(notice.right).toBeLessThanOrEqual(bounds.right)
          expect(
            Math.abs(notice.left + notice.width / 2 - bounds.left - bounds.width / 2),
          ).toBeLessThan(1)
          expect(notice.top).toBeGreaterThanOrEqual(space.top)
          expect(notice.bottom).toBeLessThanOrEqual(space.bottom)
          expect(notice.top).toBeGreaterThan(
            page.getByTestId('roster-pager').element().getBoundingClientRect().bottom,
          )
        }
        if (warning) checkNotice()
        else {
          expect(document.querySelector('[data-slot="page-notice-space"]')).toBeNull()
          expect(card.getBoundingClientRect().bottom - pager.bottom).toBeLessThanOrEqual(16)
        }
        // The bottom row's menu and every page remain usable at the very end.
        await rows().last().getByTestId('participant-actions').click()
        await expect.element(page.getByTestId('participant-standing')).toBeVisible()
        await userEvent.keyboard('{Escape}')
        if (warning) {
          scroller.scrollTop = 0
          await page.getByTestId('roster-tree-toggle').click()
          await expect.element(page.getByTestId('roster-unit-tree')).not.toBeVisible()
          await expect.poll(end).toBeLessThanOrEqual(1)
          await expect
            .poll(() => {
              const notice = placement.element().getBoundingClientRect()
              const bounds = card.getBoundingClientRect()
              return Math.abs(notice.left + notice.width / 2 - bounds.left - bounds.width / 2)
            })
            .toBeLessThan(1)
          checkNotice()
        }
        await page.getByTestId('roster-pager').getByRole('button', { name: '3' }).click()
        await expect.element(rows().last()).toHaveAttribute('data-participant', id(45))
      } finally {
        await page.viewport(1280, 800)
      }
    },
  )

  it('offers the same scope, search and folding controls as the organization tree', async () => {
    const asked = vi.fn((request: Request) => pageOf(request))
    await open({ listRosterUnits: deepUnits, listParticipantAccounts: asked })
    const tree = page.getByTestId('roster-unit-tree')
    const chosen = tree.getByRole('button', { name: '计算机科学与技术2023级1班', exact: true })
    await expect.element(chosen).toBeVisible()
    await tree.getByRole('button', { name: '组织树选项' }).click()
    await page.getByTestId('roster-scope-self').click()
    await chosen.click()
    await expect.poll(() => asked.mock.calls.at(-1)![0].query?.['orgScope']).toBe('self')
    await tree.getByRole('button', { name: '组织树选项' }).click()
    await page.getByRole('menuitem', { name: '收起全部' }).click()
    await expect.element(chosen).not.toBeInTheDocument()
    await tree.getByRole('searchbox').fill('2023级1班')
    await expect.element(chosen).toBeVisible()
    await chosen.click()
    await expect.poll(() => addressNow()).not.toContain('list-unit=')
  })

  it('animates organization tree branches in both directions', async () => {
    await commands.emulateMedia({ reducedMotion: 'no-preference' })
    try {
      await open({ listRosterUnits: deepUnits })
      const tree = page.getByTestId('roster-unit-tree')
      const toggle = tree.getByRole('button', { name: '展开或收起 示例大学', exact: true })
      await expect.element(toggle).toBeVisible()
      const region = toggle
        .element()
        .closest('[data-slot="collapsible"]')!
        .querySelector<HTMLElement>('[data-slot="collapsible-content"]')!
      const fullHeight = region.getBoundingClientRect().height
      expect(fullHeight).toBeGreaterThan(100)
      for (const closing of [true, false]) {
        await toggle.click()
        const heightMotion = () =>
          region
            .getAnimations()
            .find((animation) =>
              (animation.effect as KeyframeEffect)
                .getKeyframes()
                .some((frame) => 'height' in frame),
            )
        await expect.poll(heightMotion).toBeDefined()
        const motion = heightMotion()!
        motion.pause()
        motion.currentTime = Number((motion.effect as KeyframeEffect).getTiming().duration) / 2
        const halfway = region.getBoundingClientRect().height
        expect(halfway).toBeGreaterThan(0)
        expect(halfway).toBeLessThan(fullHeight)
        expect(region.querySelector<HTMLElement>('[inert]') !== null).toBe(closing)
        motion.finish()
        await expect
          .poll(() => region.getBoundingClientRect().height)
          .toBeCloseTo(closing ? 0 : fullHeight, 2)
      }
    } finally {
      await commands.emulateMedia({ reducedMotion: 'reduce' })
    }
  })

  // The words for a missing number run past the number's column in English;
  // under the column's head a dash says it, and the words stay a hover and
  // a reader away rather than cut off at the column's edge.
  it('says a missing number with a dash that is never cut, the words a hover away', async () => {
    await page.viewport(1440, 900)
    await open(
      {
        listParticipantAccounts: (request: Request) =>
          pageOf(request, [person(1), person(2, { businessNo: null })]),
      },
      undefined,
      undefined,
      'en-US',
    )
    await expect.poll(() => rows().elements().length).toBe(2)
    const none = page.getByTestId('participant-no-number')
    await expect.element(none).toBeVisible()
    expect(none.elements()).toHaveLength(1)
    const cell = none.element().parentElement!
    // nothing of it runs past the column
    expect(cell.scrollWidth).toBeLessThanOrEqual(cell.clientWidth)
    // the eye gets a dash, a pointer and a reader the same words
    const dash = none.element().querySelector('[aria-hidden="true"]')!
    const heard = (none.element().textContent ?? '').replace(dash.textContent ?? '', '').trim()
    expect(heard).not.toBe('')
    expect(cell.getAttribute('title')).toBe(heard)
  })

  // too narrow for a column per kind, the kinds share one column as words
  it('widens the waiting column to at least the page’s longest answer', async () => {
    await open(
      {
        listParticipantAccounts: (request: Request) =>
          pageOf(request, [
            person(1, { filings: { ...NONE, inReview: 2, toSupplement: 1 } }),
            person(2),
          ]),
      },
      undefined,
      1000,
    )
    const busy = page.getByTestId('participant-filings').first()
    await expect.element(busy).toHaveAttribute('data-waiting', 'some')
    const counts = Array.from(busy.element().querySelectorAll('[data-filings-word]')).map((one) =>
      one.getBoundingClientRect(),
    )
    // the counts stand on one line, inside their cell
    expect(new Set(counts.map((one) => Math.round(one.top))).size).toBe(1)
    const cell = busy.element().parentElement!.getBoundingClientRect()
    expect(counts.at(-1)!.right).toBeLessThanOrEqual(cell.right + 0.5)
    expect(waitingWidth()).toBeGreaterThan(60)
  })

  // With the room for them, each kind of waiting stands in a column of its
  // own, its count under its head and nothing waiting a quiet dash.
  it.each([1440, 1920, 2560])(
    'distributes five waiting columns across the available room at %i',
    async (width) => {
      await page.viewport(width, 1000)
      try {
        await open(
          {
            listRosterUnits: deepUnits,
            listParticipantAccounts: (request: Request) =>
              pageOf(request, [
                deep(1),
                deep(2, { filings: { ...NONE, reconsidering: 1, inReview: 3, toRevise: 1 } }),
              ]),
          },
          undefined,
          width - 224,
        )
        const busy = page.getByTestId('participant-filings').nth(1)
        await expect.element(busy).toHaveAttribute('data-waiting', 'some')
        const kinds = Array.from(busy.element().querySelectorAll<HTMLElement>('[data-kind]'))
        expect(kinds.map((one) => [one.dataset['kind'], one.textContent])).toEqual([
          ['inReview', '3'],
          ['toSupplement', '—'],
          ['toRevise', '1'],
          ['reconsidering', '1'],
          ['blocked', '—'],
        ])
        const head = page.getByTestId('roster').element().firstElementChild!
        for (const [kind, words] of [
          ['inReview', '审核中'],
          ['toSupplement', '待补充'],
          ['toRevise', '待修改'],
          ['reconsidering', '申诉复查'],
          ['blocked', '无人可审'],
        ] as const) {
          const title = Array.from(head.querySelectorAll('span')).find(
            (one) => one.textContent === words,
          )!
          const above = title.getBoundingClientRect()
          const count = kinds.find((one) => one.dataset['kind'] === kind)!.getBoundingClientRect()
          expect(
            Math.abs(above.left + above.width / 2 - (count.left + count.width / 2)),
          ).toBeLessThan(1)
        }
        // a reader hears the counts as words
        expect(busy.element().textContent).toContain('审核中 3')
        const row = rows().nth(1).element()
        // The responsive facts wrapper is display:contents across a row.
        // Measure the cells it exposes to the grid, not that boxless wrapper.
        const who = rows()
          .nth(1)
          .getByTestId('participant-who')
          .element()
          .parentElement!.getBoundingClientRect()
        const waiting = busy.element().parentElement!.getBoundingClientRect()
        const total = rows()
          .nth(1)
          .getByTestId('participant-score')
          .element()
          .parentElement!.parentElement!.getBoundingClientRect()
        expect(who.width).toBeLessThanOrEqual(480)
        expect(waiting.left - who.right).toBeCloseTo(16, 1)
        expect(total.left - waiting.right).toBeCloseTo(16, 1)
        const tracks = getComputedStyle(busy.element())
          .gridTemplateColumns.split(' ')
          .map(Number.parseFloat)
        expect(tracks).toHaveLength(5)
        expect(Math.max(...tracks) - Math.min(...tracks)).toBeLessThan(1)
        expect(tracks.reduce((sum, track) => sum + track, 0)).toBeCloseTo(waiting.width, 1)
        expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth)
      } finally {
        await page.viewport(1280, 800)
      }
    },
  )

  // Beside the rail on a laptop or a tablet held sideways, the unit, the
  // search and the three choices share one row: the choices give a little
  // rather than the last of them dropping to a line of its own.
  it.each([1024, 1100])('keeps the toolbar on one row beside the rail at %i', async (width) => {
    await page.viewport(width, 800)
    try {
      // the column the rail and a scrollbar's gutter leave the page
      await open({}, undefined, width - 224 - 15)
      const controls = [
        page.getByTestId('roster-unit-switch'),
        page.getByRole('searchbox'),
        page.getByTestId('roster-status'),
        page.getByTestId('roster-waiting'),
        page.getByTestId('roster-sort'),
      ]
      for (const control of controls) await expect.element(control).toBeVisible()
      const tops = controls.map((one) => Math.round(one.element().getBoundingClientRect().top))
      expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(2)
      // and the unit it names is said whole
      const name = page.getByTestId('roster-unit-switch').element().querySelector('span')!
      expect(name.scrollWidth).toBeLessThanOrEqual(name.clientWidth)
    } finally {
      await page.viewport(1280, 800)
    }
  })

  it('names a row’s unit from its own end, folding the parents that do not fit', async () => {
    await open(
      {
        listRosterUnits: deepUnits,
        listParticipantAccounts: (request: Request) => pageOf(request, [deep(1)]),
      },
      undefined,
      1280 - 224 - 17,
    )
    const unit = page.getByTestId('participant-unit').first()
    const whole = '计算机与软件学院 / 2023级 / 计算机科学与技术 / 计算机科学与技术2023级1班'
    await expect.element(unit).toHaveAttribute('data-path', whole)
    // one hint for the whole of it, on the line itself, and none around it
    const path = unit.getByTestId('unit-path')
    await expect.element(path).toHaveAttribute('title', whole)
    expect(unit.element().hasAttribute('title')).toBe(false)
    await expect.element(path).toHaveAttribute('data-clipped', 'true')
    // the class is on the line; the college, first on the path, is what gave way
    const line = path.element().getBoundingClientRect()
    const onLine = (index: number) => {
      const step = path.element().querySelector(`[data-path-step="${index}"]`)!
      const box = step.getBoundingClientRect()
      return box.top < line.bottom - 1 && box.bottom > line.top + 1
    }
    expect(onLine(3)).toBe(true)
    expect(onLine(0)).toBe(false)
  })

  it('folds the unit tree away on request, and remembers that it did', async () => {
    await open()
    const tree = page.getByRole('button', { name: '软件学院', exact: true })
    await expect.element(tree).toBeVisible()
    await expect.element(page.getByTestId('split-handle')).toHaveAttribute('aria-valuenow', '312')
    const roster = page.getByTestId('roster').element()
    const beside = page.getByTestId('roster').element().getBoundingClientRect().width
    await page.getByRole('button', { name: '收起组织树' }).click()
    await expect.element(page.getByTestId('roster-unit-tree')).not.toBeVisible()
    expect(page.getByTestId('roster').element()).toBe(roster)
    expect(document.activeElement).toBe(page.getByTestId('roster-tree-toggle').element())
    // the list takes the room the tree gave up
    await expect
      .poll(() => page.getByTestId('roster').element().getBoundingClientRect().width)
      .toBeGreaterThan(beside + 150)
    const fold = page.getByTestId('roster-tree-toggle')
    await expect.element(fold).toHaveAttribute('data-open', 'false')
    await expect.element(fold).toHaveAttribute('aria-expanded', 'false')
    expect(
      JSON.parse(localStorage.getItem('qualy.ui') ?? '{}').values['assessment-roster-tree-folded'],
    ).toBe(true)
  })

  it('comes back to a folded tree folded, with the unit said in its place', async () => {
    await open(
      {},
      `/assessment/batches/${BATCH_ID}/results?list-unit=${COLLEGE}`,
      undefined,
      'zh-CN',
      { 'assessment-roster-tree-folded': true },
    )
    await expect
      .element(page.getByTestId('roster-tree-toggle'))
      .toHaveAttribute('data-unit', COLLEGE)
    expect(page.getByRole('button', { name: '软件学院', exact: true }).elements()).toHaveLength(0)
    await page.getByTestId('roster-tree-toggle').click()
    await expect.element(page.getByRole('button', { name: '软件学院', exact: true })).toBeVisible()
  })

  it('keeps each total against the row’s end, beside its menu', async () => {
    await open()
    const score = page.getByTestId('participant-score').first()
    await expect.element(score).toHaveAttribute('data-score', '80.00')
    // the total's seat, then the cell it stands in
    const cell = score.element().parentElement!.parentElement!
    expect(
      cell.getBoundingClientRect().right - score.element().getBoundingClientRect().right,
    ).toBeCloseTo(12, 1)
    const menu = rows().first().getByTestId('participant-actions').element().getBoundingClientRect()
    expect(menu.left - score.element().getBoundingClientRect().right).toBeGreaterThanOrEqual(28)
  })

  it('draws no count and no pages over a roster with nobody on it', async () => {
    await open({ listParticipantAccounts: (request: Request) => pageOf(request, []) })
    await expect.element(page.getByTestId('roster')).toBeVisible()
    expect(page.getByTestId('roster-total').elements()).toHaveLength(0)
    expect(page.getByTestId('roster-pager').elements()).toHaveLength(0)
  })

  it('leaves a phone row with nothing waiting without an empty fact', async () => {
    await page.viewport(390, 844)
    try {
      await open({
        listParticipantAccounts: (request: Request) =>
          pageOf(request, [person(1, { filings: { ...NONE, inReview: 1 } }), person(2)]),
      })
      await expect.element(rows().nth(1)).toBeVisible()
      expect(rows().nth(1).getByTestId('participant-filings').elements()).toHaveLength(0)
      await expect
        .element(rows().first().getByTestId('participant-filings'))
        .toHaveAttribute('data-waiting', 'some')
    } finally {
      await page.viewport(1280, 800)
    }
  })
})

// Compare the streamed outline with the populated screen, not a second
// handwritten copy of its CSS. The shell supplies a size container before
// hydration; no fallback is allowed to measure the window to find its foot.
describe('roster first-paint geometry', () => {
  it.each([
    [1440, 900, 224, {}],
    [1440, 900, 224, { 'assessment-roster-tree-width': 264 }],
    [1440, 900, 52, { 'assessment-roster-tree-folded': true }],
    [1180, 820, 224, {}],
    [390, 844, 0, {}],
    [375, 640, 0, {}],
  ] as const)(
    'keeps the real roster measure at %i × %i (rail %i, preferences %j)',
    async (width, height, rail, preferences) => {
      await page.viewport(width, height)
      try {
        const loaded = await open(
          {
            listParticipantAccounts: (request: Request) =>
              pageOf(
                request,
                EVERYONE.map((one) => ({
                  ...one,
                  filings: { ...NONE, inReview: 2 },
                })),
              ),
          },
          undefined,
          width - rail,
          'zh-CN',
          preferences,
          112,
        )
        await expect.element(rows().first()).toBeVisible()
        await expect
          .element(page.getByTestId('participant-score').first())
          .toHaveAttribute('data-score-state', 'scored')
        const realRow = rows().first().element().getBoundingClientRect()
        const realCard = page.getByTestId('roster').element().getBoundingClientRect()
        const realHeading = page.getByTestId('roster-heading').element().getBoundingClientRect()
        const realTree =
          width >= 1280 && !('assessment-roster-tree-folded' in preferences)
            ? page.getByTestId('roster-unit-tree').element().getBoundingClientRect()
            : null
        await loaded.unmount()
        await renderScreen({
          layoutPreferences: preferences,
          client: fakeClient({ app: { getManifest: () => Effect.succeed(emptyManifest()) } }),
          children: (
            <div
              style={{
                width: width - rail,
                height: '100dvh',
                display: 'flex',
                flexDirection: 'column',
              }}
            >
              <div style={{ height: 112, flexShrink: 0 }} />
              <div
                data-testid="skeleton-scroll"
                style={{ flex: 1, minHeight: 0, containerType: 'size', overflowY: 'auto' }}
              >
                <ParticipantRosterSkeleton />
              </div>
            </div>
          ),
        })
        await expect.element(page.getByTestId('roster-pending')).toBeVisible()
        const pending = page.getByTestId('roster-pending').element()
        const card = page.getByTestId('roster-skeleton').element().getBoundingClientRect()
        const first = page
          .getByTestId('roster-skeleton-row')
          .first()
          .element()
          .getBoundingClientRect()
        const heading = pending.querySelector('header')!.getBoundingClientRect()
        expect(Math.abs(heading.height - realHeading.height)).toBeLessThanOrEqual(1)
        expect(Math.abs(card.left - realCard.left)).toBeLessThanOrEqual(1)
        expect(Math.abs(card.width - realCard.width)).toBeLessThanOrEqual(1)
        expect(Math.abs(card.top - realCard.top)).toBeLessThanOrEqual(1)
        expect(Math.abs(first.height - realRow.height)).toBeLessThanOrEqual(2)
        expect(Math.abs(first.top - realRow.top)).toBeLessThanOrEqual(1)
        const scroll = page.getByTestId('skeleton-scroll').element()
        expect(
          Math.abs(card.bottom - (scroll.getBoundingClientRect().bottom - 16)),
        ).toBeLessThanOrEqual(1)
        expect(scroll.scrollHeight - scroll.clientHeight).toBeLessThanOrEqual(1)
        expect(scroll.scrollWidth - scroll.clientWidth).toBeLessThanOrEqual(1)
        if (realTree) {
          const tree = page.getByTestId('roster-skeleton-tree').element().getBoundingClientRect()
          expect(Math.abs(tree.left - realTree.left)).toBeLessThanOrEqual(1)
          expect(Math.abs(tree.width - realTree.width)).toBeLessThanOrEqual(1)
          expect(Math.abs(tree.bottom - card.bottom)).toBeLessThanOrEqual(1)
        } else await expect.element(page.getByTestId('roster-skeleton-tree')).not.toBeVisible()
        expect(pending.querySelector('button, input, select, a[href]')).toBeNull()
        // The same mounted fallback grows with the available room, without
        // adding rows, changing data or waiting for a measured layout pass.
        const rowCount = pending.querySelectorAll('[data-testid="roster-skeleton-row"]').length
        await page.viewport(width, height + 160)
        const taller = page.getByTestId('roster-skeleton').element().getBoundingClientRect()
        expect(Math.abs(taller.bottom - card.bottom - 160)).toBeLessThanOrEqual(1)
        expect(pending.querySelectorAll('[data-testid="roster-skeleton-row"]').length).toBe(
          rowCount,
        )
      } finally {
        await page.viewport(1280, 800)
      }
    },
  )
})
