import { describe, expect, it } from 'vitest'
import { browsing, claims, openQuestion, openWaiting, press, signIn } from './support.ts'

// A reviewer passes a claim, and the person who filed it sees it passed.
//
// The baseline's running round is in its review stage, and the demonstration
// student's computer design contest claim waits with the counsellor, the one
// review it needs. Everything below goes through the browser and the real
// server: the desk, the material, the decision, and the student's own view
// of it afterwards.

const CONTEST = '中国大学生计算机设计大赛'

describe('a claim passed in review', () => {
  const session = browsing()

  it('is opened with its material, passed, and seen passed by its owner', async () => {
    const page = session.page()
    await signIn(page, 'counsellor')

    // the student's claim, found on the reviewer's desk and opened on the bench
    await openWaiting(page, CONTEST)

    // the material is the file the student uploaded, served to the reviewer
    const material = page.getByTestId('paper').getByRole('link').first()
    await material.waitFor()
    const served = await page.request.get((await material.getAttribute('href'))!)
    expect(served.status()).toBe(200)
    expect(served.headers()['content-type']).toMatch(/^(image\/|application\/pdf)/)
    expect((await served.body()).length).toBeGreaterThan(1000)

    // the decision, with a word for the student - sent once the moment to
    // take it back has passed, which is the request waited for here
    const decision = page.getByTestId('decision')
    await press(page.getByTestId('bench-acts').locator('[data-act="approve"]'), decision)
    await decision.getByLabel('审核意见').fill('材料齐全，同意')
    const decided = page.waitForResponse(
      (response) => response.request().method() === 'POST' && response.url().endsWith('/decisions'),
      { timeout: 30_000 },
    )
    await page.getByTestId('decide').click()
    expect((await decided).status()).toBeLessThan(300)

    // the student, signing in afresh, finds the claim passed
    await page.context().clearCookies()
    await signIn(page, 'student')
    await openQuestion(page, '学科竞赛')
    const claim = claims(page).filter({ hasText: CONTEST })
    await expect.poll(() => claim.getAttribute('data-state'), { timeout: 20_000 }).toBe('settled')
    await claim.click()
    const sheet = page.getByTestId('claim-sheet')
    await expect.poll(() => sheet.textContent(), { timeout: 20_000 }).toContain('材料齐全，同意')
    expect(await sheet.getByTestId('claim-state').textContent()).toBe('已通过')
  })
})
