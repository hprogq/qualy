import { describe, expect, it } from 'vitest'
import { graveViolations } from './axe.ts'
import { browsing, press, signIn, stack } from './support.ts'

// What a round came to, published by whoever runs it and read by somebody in
// it: a copy is made and looked over, confirmed, which works all of it out
// again from the record, and is there for the student from that moment on -
// saying of them what the lead was shown of them.

const NAME = '旅程公示'

describe('a round published', () => {
  const session = browsing({ context: { bypassCSP: true } })

  it('is made and confirmed by its lead, and read by somebody in it', async () => {
    const page = session.page()
    await signIn(page, 'lead')
    // a round has one draft at a time, and the baseline may have been left with one
    const publications = `/api/assessment/batches/${stack.round}/publications`
    const { items: known } = (await (await page.request.get(publications)).json()) as {
      items: readonly { id: string; state: string }[]
    }
    for (const { id, state } of known) {
      if (state !== 'draft') continue
      const gone = await page.request.delete(`/api/assessment/publications/${id}`)
      expect(gone.status()).toBe(200)
    }
    await page.goto(`/assessment/batches/${stack.round}/publications`)
    const name = page.getByRole('textbox', { name: '公示名称' })
    await press(page.getByTestId('publication-to-make'), name)
    await name.fill(NAME)
    await page.getByTestId('publication-make').click()

    // a draft: how the results lie, and nobody but its lead sees it
    await page.getByTestId('results-tab').waitFor({ timeout: 60_000 })
    await page.getByRole('heading', { name: NAME }).waitFor()
    // read once the dialog is gone, with what it laid over the page
    await expect.poll(() => page.getByRole('dialog').count()).toBe(0)
    expect(await graveViolations(page, 'a draft publication')).toEqual([])

    // what it says of the student, as whoever publishes reads it
    await page.getByRole('searchbox', { name: '搜索人员' }).fill(stack.student.businessNo)
    const row = page.getByTestId('account-row')
    await expect.poll(() => row.count(), { timeout: 20_000 }).toBe(1)
    // the last figure of the line that is no difference from the time before
    const total = [...((await row.textContent()) ?? '').matchAll(/(?<![+−\d.])\d+\.\d\d/g)].at(
      -1,
    )?.[0]
    expect(total).toBeDefined()

    // what is still to be decided about it
    await page.getByRole('tab', { name: '公示设置' }).click()
    await page.getByTestId('publication-settings').waitFor()
    expect(await graveViolations(page, 'the settings of a publication')).toEqual([])

    await page.getByTestId('publication-to-confirm').click()
    await page.getByTestId('publication-confirm').click()
    await expect
      // the head's, and not that of the page people have before them beside the settings
      .poll(() => page.getByTestId('publication-state').first().getAttribute('data-state'), {
        timeout: 60_000,
      })
      .toBe('open')

    // the student is led to it, and reads the same
    await page.context().clearCookies()
    await signIn(page, 'student')
    await page.goto(`/assessment/batches/${stack.round}`)
    await page.getByTestId('publication-notice').filter({ hasText: NAME }).waitFor()
    await page.goto(`/assessment/batches/${stack.round}/published`)
    // the one that is on the screen: the html has the shape of either width in it
    const shown = page.getByTestId('publication').filter({ visible: true })
    await shown.waitFor()
    await expect.poll(() => shown.textContent()).toContain(NAME)
    expect(await shown.textContent()).toContain(total)
    expect(await graveViolations(page, 'a publication as its people read it')).toEqual([])
  })
})
