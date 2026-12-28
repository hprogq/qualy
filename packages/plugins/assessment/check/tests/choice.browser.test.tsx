import { Effect } from 'effect'
import { beforeEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import type { Choice } from '../src/client/api.ts'
import FilingChoice from '../src/client/choice/FilingChoice.tsx'
import OwnChoice from '../src/client/choice/OwnChoice.tsx'
import { apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// What somebody says to having their claims read by a model: where they hand
// one in for the first time, and where all of theirs stand.

const BATCH = '01920000-0000-7000-8000-0000000000b1'
const terms = [{ key: 'purpose:check.purpose', label: '核对是否一致' }]

const choiceOf = (more: Partial<Choice> = {}): Choice => ({
  choice: null,
  madeAt: null,
  holds: false,
  terms,
  digest: 'now',
  ...more,
})

const server = (first: Choice | null) => {
  let choice = first
  const sent: unknown[] = []
  return {
    sent,
    client: fakeClient({
      app: { getManifest: () => Effect.succeed(emptyManifest()) },
      assessmentCheck: {
        getCheckChoice: () =>
          choice === null
            ? Effect.fail(apiError('ASSESSMENT_CHECK_UNAVAILABLE'))
            : Effect.succeed(choice),
        putCheckChoice: ({
          payload,
        }: {
          payload: { choice: 'agreed' | 'declined' | 'withdrawn' }
        }) =>
          Effect.sync(() => {
            sent.push(payload)
            choice = choiceOf({
              choice: payload.choice,
              madeAt: '2026-12-22T02:24:00.000Z',
              holds: payload.choice === 'agreed',
            })
            return choice
          }),
      },
    }),
  }
}

const inForm = (first: Choice | null) => {
  const { sent, client } = server(first)
  return renderScreen({
    client,
    route: '/',
    routes: [{ path: '/', element: <FilingChoice context={{ batchId: BATCH }} /> }],
  }).then(() => sent)
}

const overClaims = (first: Choice | null) => {
  const { sent, client } = server(first)
  return renderScreen({
    client,
    route: '/',
    routes: [
      {
        path: '/',
        element: (
          <div>
            <OwnChoice context={{ batchId: BATCH, shown: 'line' }} />
            <OwnChoice context={{ batchId: BATCH, shown: 'block' }} />
            <p data-testid="under">under</p>
          </div>
        ),
      },
    ],
  }).then(() => sent)
}

const asked = () => page.getByTestId('check-choice')
const stands = () => page.getByTestId('check-stands')

beforeEach(() => page.viewport(1280, 800))

describe('where a claim is handed in', () => {
  it('is asked once, and answered with the terms that were shown', async () => {
    const sent = await inForm(choiceOf())
    // neither is chosen for anybody
    await expect.element(asked()).toBeVisible()
    for (const radio of page.getByRole('radio').elements()) {
      expect((radio as HTMLInputElement).checked).toBe(false)
    }
    await page.getByRole('radio', { name: '同意', exact: true }).click()
    await expect.poll(() => sent).toEqual([{ choice: 'agreed', digest: 'now' }])
    // and it stays in sight, to be thought better of, while the form is open
    await expect.element(page.getByRole('radio', { name: '同意', exact: true })).toBeChecked()
    await page.getByRole('radio', { name: '不同意' }).click()
    await expect.poll(() => sent).toHaveLength(2)
  })

  it('is not asked again, nor where there is no such thing', async () => {
    await inForm(choiceOf({ choice: 'declined', madeAt: '2026-12-22T02:24:00.000Z' }))
    await expect.poll(() => asked().elements()).toHaveLength(0)
    await inForm(null)
    await expect.poll(() => asked().elements()).toHaveLength(0)
  })
})

describe('where all of somebody’s claims stand', () => {
  it('says what they said, and takes it back after asking once', async () => {
    const sent = await overClaims(
      choiceOf({ choice: 'agreed', holds: true, madeAt: '2026-12-22T02:24:00.000Z' }),
    )
    await expect.element(stands()).toHaveTextContent('AI 核对已同意')
    await stands().click()
    await page.getByRole('button', { name: '撤回同意' }).click()
    const dialog = page.getByRole('alertdialog')
    await dialog.getByRole('button', { name: '撤回同意' }).click()
    await expect.poll(() => sent).toEqual([{ choice: 'withdrawn' }])
    await expect.element(stands()).toHaveTextContent('AI 核对已撤回')
  })

  it('asks again where what they agreed to is not what would be done now', async () => {
    const sent = await overClaims(
      choiceOf({ choice: 'agreed', holds: false, madeAt: '2026-12-22T02:24:00.000Z' }),
    )
    const again = page.getByTestId('check-again')
    await expect.element(again).toBeVisible()
    await expect.poll(() => stands().element().textContent).toContain('待重新选择')
    await again.getByRole('button', { name: '同意', exact: true }).click()
    await expect.poll(() => sent).toEqual([{ choice: 'agreed', digest: 'now' }])
    await expect.element(again).not.toBeInTheDocument()
  })

  it('says nothing to somebody who said nothing', async () => {
    await overClaims(choiceOf())
    await expect.element(page.getByTestId('under')).toBeVisible()
    expect(stands().elements()).toHaveLength(0)
  })
})
