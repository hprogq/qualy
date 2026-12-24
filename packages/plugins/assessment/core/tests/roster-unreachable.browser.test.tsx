import { Effect, Queue, Stream } from 'effect'
import { describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { atRest } from './support/motion.tsx'
import { batch, id, open, type Request, rows } from './support/roster-pages.tsx'
import { addressNow } from './support/screen.tsx'

// People the review steps find nobody for.

// Some question's review steps can find somebody on the roster nowhere - they
// sit under no unit a step asks for - so they cannot file it. Nothing about
// the roster or the questions is refused for it (§32.93). Global warnings
// belong to project configuration; admission outcomes still say what the
// write just did and open the questions and people behind it on request.
describe('people the review steps find nowhere', () => {
  const QUESTION = '55555555-5555-4555-8555-555555555555'
  const alerts = (cannotSubmit: number) => () =>
    Effect.succeed({
      groups: [],
      blocked: { groupPage: 1, groupTotal: 0, pageSize: 20, waiting: 0, units: 0 },
      unreachable: {
        routes:
          cannotSubmit === 0
            ? []
            : [
                {
                  itemId: QUESTION,
                  itemTitle: '班级荣誉',
                  route: 'normal' as const,
                  participants: cannotSubmit,
                  levelNames: ['班级'],
                },
                {
                  itemId: '66666666-6666-4666-8666-666666666666',
                  itemTitle: '申诉走复核',
                  route: 'escalation' as const,
                  participants: 1,
                  levelNames: ['学院'],
                },
              ],
        cannotSubmit,
        cannotAppeal: cannotSubmit === 0 ? 0 : 1,
      },
    })
  const unreachable = vi.fn((request: Request) => {
    const at = Number(request.query?.['page'] ?? 1)
    return Effect.succeed({
      items: Array.from({ length: at === 1 ? 10 : 2 }, (_, index) => ({
        participantId: id((at - 1) * 10 + index + 1),
        userId: `u-${index}`,
        displayName: `参评人${(at - 1) * 10 + index + 1}`,
        businessNo: `2023${String(index).padStart(4, '0')}`,
        unitPath: ['示例大学', '软件学院'],
      })),
      total: 12,
      page: at,
      pageSize: 10,
    })
  })
  const admission = {
    listParticipantCandidates: () =>
      Effect.succeed({
        items: [
          {
            userId: 'u-new',
            displayName: '新同学',
            businessNo: '20230099',
            userTypeName: '学生',
            roster: null,
          },
        ],
        total: 1,
        page: 1,
        pageSize: 20,
      }),
    addParticipants: () =>
      Effect.succeed({ added: 1, skipped: 0, cannotSubmit: 1, systemAccounts: 0 }),
  }
  const reviewAdmission = async () => {
    await page.getByRole('button', { name: '添加人员' }).click()
    await page.getByRole('checkbox', { name: '新同学' }).click()
    await page.getByRole('button', { name: '添加 1 人' }).click()
    await page.getByTestId('admission-outcome').getByRole('button', { name: '查看' }).click()
  }

  it('reads the questions and people only when an admission outcome opens them', async () => {
    const asked = vi.fn(alerts(12))
    await open({ ...admission, reviewAlerts: asked, listUnreachableParticipants: unreachable })
    await expect.element(rows().first()).toBeVisible()
    expect(asked).not.toHaveBeenCalled()
    await reviewAdmission()
    const dialog = page.getByTestId('unreachable-dialog')
    await expect.element(dialog).toBeVisible()
    // the questions people cannot file; an appeal's route is another matter
    const questions = dialog.getByTestId('unreachable-question')
    await expect.element(questions).toHaveAttribute('data-item', QUESTION)
    expect(questions.elements()).toHaveLength(1)
    // whom, a page at a time, beside the question that is open
    await expect.element(questions).toHaveAttribute('data-chosen', 'true')
    const people = dialog.getByTestId('unreachable-people')
    await expect.element(people).toHaveAttribute('data-total', '12')
    expect(unreachable.mock.calls.at(-1)![0].query).toMatchObject({
      itemId: QUESTION,
      route: 'normal',
      page: '1',
    })
    await dialog.getByTestId('unreachable-pager').getByRole('button', { name: '2' }).click()
    await expect.poll(() => unreachable.mock.calls.at(-1)![0].query?.['page']).toBe('2')
    // a person opens on a press, and the dialog goes with the list
    await dialog.getByRole('button', { name: /参评人11/ }).click()
    await expect.poll(() => addressNow()).toContain(`participant=${id(11)}`)
    await expect.element(dialog).not.toBeInTheDocument()
  })

  it.each([0, 12])(
    'does not read or repeat a global warning for %i unfileable people',
    async (count) => {
      const asked = vi.fn(alerts(count))
      await open({ reviewAlerts: asked })
      await expect.element(rows().first()).toBeVisible()
      expect(asked).not.toHaveBeenCalled()
      expect(page.getByTestId('unreachable-notice').elements()).toHaveLength(0)
      expect(document.querySelector('[data-slot="page-notice-space"]')).toBeNull()
    },
  )

  it('keeps roster warnings in the shared bottom stack without redundant tooltips', async () => {
    const moved = () =>
      Effect.succeed({ items: [], nextCursor: null, changedTotal: 2, unavailableTotal: 0 })
    for (const [wide, high] of [
      [1280, 800],
      [390, 844],
    ] as const) {
      await page.viewport(wide, high)
      const { unmount } = await open({
        reviewAlerts: alerts(12),
        listParticipantPlacements: moved,
      })
      const box = page.getByTestId('page-notices')
      await expect.element(box.getByTestId('placement-notice')).toBeVisible()
      const placed = box.getByTestId('placement-notice').element().getBoundingClientRect()
      expect(page.getByTestId('unreachable-notice').elements()).toHaveLength(0)
      expect(placed.bottom).toBeLessThan(high)
      expect(placed.left).toBeGreaterThanOrEqual(0)
      expect(placed.right).toBeLessThanOrEqual(wide)
      expect(getComputedStyle(box.element().parentElement!).position).toBe('sticky')
      const heading = page.getByTestId('roster-heading')
      expect(heading.element().contains(box.element())).toBe(false)
      expect(box.element().querySelector('[title]')).toBeNull()
      const notice = box.getByTestId('placement-notice')
      expect(notice.element().tagName).toBe('BUTTON')
      expect(notice.element().getAttribute('aria-label')).not.toBe('')
      expect(placed.width).toBeGreaterThanOrEqual(32)
      await notice.click()
      await expect.element(page.getByTestId('placement-dialog')).toBeVisible()
      await unmount()
    }
    await page.viewport(1280, 800)
  })

  it.each([
    [1440, 'zh-CN'],
    [1440, 'en-US'],
    [390, 'zh-CN'],
    [390, 'en-US'],
  ] as const)(
    'does not shift the roster when notices arrive at %i px in %s',
    async (width, locale) => {
      await page.viewport(width, 900)
      try {
        let release = () => {}
        const held = new Promise<void>((resolve) => {
          release = resolve
        })
        await open(
          {
            listParticipantPlacements: () =>
              Effect.promise(() => held).pipe(
                Effect.as({
                  items: [],
                  nextCursor: null,
                  changedTotal: 12,
                  unavailableTotal: 0,
                }),
              ),
          },
          undefined,
          width === 1440 ? 1440 - 224 : undefined,
          locale,
        )
        await expect.element(rows().first()).toBeVisible()
        // measured where the roster comes to rest, not mid entrance
        const roster = page.getByTestId('roster').element()
        await expect.poll(() => atRest(roster)).toBe(true)
        const top = roster.getBoundingClientRect().top
        const height = page.getByTestId('roster-heading').element().getBoundingClientRect().height
        release()
        await expect.element(page.getByTestId('placement-notice')).toBeVisible()
        expect(page.getByTestId('roster').element().getBoundingClientRect().top).toBe(top)
        expect(page.getByTestId('roster-heading').element().getBoundingClientRect().height).toBe(
          height,
        )
        const heading = page.getByTestId('roster-heading').element()
        expect(heading.scrollWidth).toBeLessThanOrEqual(heading.clientWidth + 1)
      } finally {
        await page.viewport(1280, 800)
      }
    },
  )

  // Only an open admission detail observes the global reading. Live events
  // keep it fresh but must never start a background request on the roster.
  it('refreshes open admission details after a question change and a reconnect', async () => {
    const said = { wake: (_kind: string) => {} }
    const watchBatch = () =>
      Effect.succeed(
        Stream.callback<{ kind: string }>((queue) =>
          Effect.sync(() => {
            said.wake = (kind) => void Queue.offerUnsafe(queue, { kind })
          }),
        ),
      )
    const held = { count: 12 }
    const asked = vi.fn(() => alerts(held.count)())
    await open({
      ...admission,
      watchBatch,
      reviewAlerts: asked,
      listUnreachableParticipants: unreachable,
    })
    await expect.element(rows().first()).toBeVisible()
    said.wake('item-changed')
    said.wake('sync')
    await new Promise((settle) => setTimeout(settle, 500))
    expect(asked).not.toHaveBeenCalled()
    await reviewAdmission()
    const question = page.getByTestId('unreachable-question').first()
    await expect.element(question).toHaveAttribute('data-count', '12')
    held.count = 3
    said.wake('item-changed')
    await expect.element(question).toHaveAttribute('data-count', '3')
    // a line that opens again finds a count read a while before
    held.count = 5
    await new Promise((settle) => setTimeout(settle, 2_300))
    said.wake('sync')
    await expect.element(question).toHaveAttribute('data-count', '5')
  })

  it('asks nothing of a reader who only re-determines', async () => {
    const asked = vi.fn(alerts(3))
    await open({
      reviewAlerts: asked,
      getBatch: () =>
        Effect.succeed({
          batch: batch({
            manageable: false,
            capabilities: {
              personal: false,
              review: false,
              record: false,
              manage: false,
              redetermine: true,
              readAll: false,
            },
          }),
        }),
    })
    await expect.element(rows().first()).toBeVisible()
    expect(asked).not.toHaveBeenCalled()
    expect(page.getByTestId('unreachable-notice').elements()).toHaveLength(0)
  })

  it('does not read or show roster warnings for an archived batch', async () => {
    const asked = vi.fn(alerts(3))
    const placements = vi.fn(() =>
      Effect.succeed({ items: [], nextCursor: null, changedTotal: 2, unavailableTotal: 0 }),
    )
    await open({
      reviewAlerts: asked,
      listParticipantPlacements: placements,
      getBatch: () => Effect.succeed({ batch: batch({ status: 'archived' }) }),
    })
    await expect.element(rows().first()).toBeVisible()
    expect(asked).not.toHaveBeenCalled()
    expect(placements).not.toHaveBeenCalled()
    expect(page.getByTestId('page-notices').elements()).toHaveLength(0)
  })

  it('keeps the add dialog open to say what the people added leave the roster with', async () => {
    await open({
      reviewAlerts: alerts(1),
      listUnreachableParticipants: unreachable,
      listParticipantCandidates: () =>
        Effect.succeed({
          items: [
            {
              userId: 'u-system',
              displayName: '系统管理员',
              businessNo: null,
              userTypeName: '系统账户',
              roster: null,
            },
          ],
          total: 1,
          page: 1,
          pageSize: 20,
        }),
      addParticipants: () =>
        Effect.succeed({ added: 1, skipped: 0, cannotSubmit: 1, systemAccounts: 1 }),
    })
    await page.getByRole('button', { name: '添加人员' }).click()
    await page.getByRole('checkbox', { name: '系统管理员' }).click()
    await page.getByRole('button', { name: '添加 1 人' }).click()
    const outcome = page.getByTestId('admission-outcome')
    await expect.element(outcome).toHaveAttribute('data-added', '1')
    await expect.element(outcome).toHaveAttribute('data-cannot-submit', '1')
    await expect.element(outcome).toHaveAttribute('data-system-accounts', '1')
    // the way on is the questions and the people concerned
    await outcome.getByRole('button', { name: '查看' }).click()
    await expect.element(page.getByTestId('unreachable-dialog')).toBeVisible()
    expect(page.getByTestId('admission-outcome').elements()).toHaveLength(0)
  })

  it('warns before an import what it would leave the roster with, and says it after', async () => {
    const imported = vi.fn(() => Effect.succeed({ added: 7, cannotSubmit: 2, systemAccounts: 0 }))
    await open({
      previewImport: () => Effect.succeed({ candidates: 7, cannotSubmit: 2, systemAccounts: 1 }),
      importParticipants: imported,
    })
    await page.getByRole('button', { name: '从组织导入' }).click()
    await page.getByTestId('import-units').getByRole('checkbox', { name: '软件学院' }).click()
    await page.getByRole('checkbox', { name: '学生' }).click()
    const warnings = page.getByTestId('import-warnings')
    await expect.element(warnings).toHaveAttribute('data-cannot-submit', '2')
    await expect.element(warnings).toHaveAttribute('data-system-accounts', '1')
    // said, and the import goes ahead all the same
    await page.getByRole('button', { name: '导入' }).click()
    await expect.poll(() => imported.mock.calls.length).toBe(1)
    const outcome = page.getByTestId('admission-outcome')
    await expect.element(outcome).toHaveAttribute('data-cannot-submit', '2')
    await page.getByRole('button', { name: '完成' }).click()
    await expect.element(outcome).not.toBeInTheDocument()
  })

  // On a short phone the choices scroll; what the import would leave the
  // roster with stays at the foot beside the button that does it, where it
  // is read before anybody presses it.
  it('keeps the warnings beside the import button however the choices scroll', async () => {
    await page.viewport(375, 640)
    try {
      await open({
        previewImport: () => Effect.succeed({ candidates: 7, cannotSubmit: 2, systemAccounts: 1 }),
      })
      await page.getByRole('button', { name: '从组织导入' }).click()
      await page.getByTestId('import-units').getByRole('checkbox', { name: '软件学院' }).click()
      await page.getByRole('checkbox', { name: '学生' }).click()
      const warnings = page.getByTestId('import-warnings')
      await expect.element(warnings).toHaveAttribute('data-cannot-submit', '2')
      const foot = warnings.element().closest('[data-slot="dialog-footer"]')
      expect(foot).not.toBeNull()
      expect(foot!.contains(page.getByRole('button', { name: '导入' }).element())).toBe(true)
      expect(warnings.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(
        window.innerHeight,
      )
    } finally {
      await page.viewport(1280, 800)
    }
  })
})
