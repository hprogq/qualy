import ResetPasswordPage from '../src/client/recovery/ResetPasswordPage.tsx'
import ConfirmEmailPage from '../src/client/recovery/ConfirmEmailPage.tsx'
import { describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { Effect } from 'effect'
import { apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'
import { CaptchaRequired } from '@qualy/plugin-captcha/contract'
import { registerCaptchaProvider, type CaptchaClientState } from '@qualy/plugin-captcha/client'
import * as m from '#messages'

// The screens mail links lead to. What they must get right is what they send:
// the token from the fragment, nothing when two new passwords differ, and a
// link spent once.

/** what a password is held to, as every page that sets one reads it */
const passwordRule = () =>
  Effect.succeed({ tenant: null, methods: [], passwordRule: { minLength: 15, maxLength: 128 } })

const client = (stubs: Record<string, Record<string, unknown>>) =>
  fakeClient({
    app: { getManifest: () => Effect.succeed(emptyManifest()) },
    ...stubs,
    auth: { listLoginMethods: passwordRule, ...stubs['auth'] },
  })

describe('a forgotten password', () => {
  it('asks for the email, and says the same whatever comes of it', async () => {
    const ask = vi.fn(() => Effect.succeed({ ok: true as const }))
    await renderScreen({
      client: client({ auth: { createPasswordReset: ask } }),
      route: '/reset-password',
      children: <ResetPasswordPage />,
    })
    // the one thing the page asks for is ready to be typed
    await expect.element(page.getByLabelText('邮箱')).toHaveFocus()
    await page.getByLabelText('邮箱').fill('zhang@school.edu')
    await page.getByRole('button', { name: '发送链接' }).click()
    await expect.element(page.getByTestId('reset-asked')).toBeInTheDocument()
    expect(ask).toHaveBeenCalledWith({ payload: { email: 'zhang@school.edu' } })
  })

  it('meets a challenge before the link is sent, and sends the proof once', async () => {
    const reports: ((state: CaptchaClientState) => void)[] = []
    const unregister = registerCaptchaProvider({
      code: 'fake',
      start: ({ onStateChange }) => {
        reports.push(onStateChange)
        onStateChange({ kind: 'working' })
        return Promise.resolve({ dispose: () => undefined })
      },
    })
    const sent: { email: string; captcha?: { provider: string; response: string } }[] = []
    try {
      await renderScreen({
        client: client({
          auth: {
            createPasswordReset: ({ payload }: { payload: (typeof sent)[number] }) =>
              Effect.suspend(() => {
                sent.push(payload)
                return payload.captcha === undefined
                  ? Effect.fail(new CaptchaRequired({ provider: 'fake', challenge: {} }))
                  : Effect.succeed({ ok: true as const })
              }),
          },
        }),
        route: '/reset-password',
        children: <ResetPasswordPage />,
      })
      const submit = page.getByTestId('reset-ask-submit')
      await page.getByLabelText('邮箱').fill('zhang@school.edu')
      await submit.click()
      await expect.element(submit).toHaveAttribute('data-captcha', 'working')
      await expect.element(submit).toBeDisabled()
      // no refusal is said: this is a check, not an error
      expect(page.getByRole('alert').elements()).toHaveLength(0)
      reports.at(-1)!({ kind: 'solved', response: 'proof' })
      await expect.element(page.getByTestId('reset-asked')).toBeInTheDocument()
      expect(sent).toEqual([
        { email: 'zhang@school.edu' },
        { email: 'zhang@school.edu', captcha: { provider: 'fake', response: 'proof' } },
      ])
    } finally {
      unregister()
    }
  })

  it('sets the new one with the token the link carried, and never two that differ', async () => {
    const redeem = vi.fn(() => Effect.succeed({ ok: true as const }))
    const assess = vi.fn(({ payload }: { payload: { token: string; password: string } }) =>
      Effect.succeed({
        checks: {
          length: [...payload.password].length >= 15,
          impersonal: !payload.password.includes('zhang'),
          unguessable: !/^(.)\1+$/.test(payload.password),
        },
      }),
    )
    await renderScreen({
      client: client({
        auth: {
          createPasswordResetInspection: () => Effect.succeed({ ok: true as const }),
          createPasswordResetAssessment: assess,
          createPasswordResetRedemption: redeem,
          listLoginMethods: () =>
            Effect.succeed({
              tenant: null,
              methods: [],
              passwordRule: { minLength: 15, maxLength: 128 },
            }),
        },
      }),
      route: '/reset-password#token=link-token',
      children: <ResetPasswordPage />,
    })
    const rule = (check: string) =>
      page
        .getByTestId('password-checklist')
        .element()
        .querySelector<HTMLElement>(`[data-check="${check}"]`)!
    const field = page.getByLabelText('新密码', { exact: true })
    await expect.element(field).toHaveFocus()
    // what it is held to is said while it is typed; a press before it holds
    // is answered by the list, and nothing is sent
    await field.fill('too short')
    await expect.element(rule('length')).toHaveAttribute('data-state', 'unmet')
    await page.getByRole('button', { name: '设置密码' }).click()
    await expect.element(rule('length')).toHaveAttribute('data-refused', 'true')
    expect(redeem).not.toHaveBeenCalled()
    // long enough, and judged by the server against the person once typing pauses
    await field.fill('zhang by the quiet sea')
    await expect.element(rule('length')).toHaveAttribute('data-state', 'met')
    await expect.element(rule('impersonal')).toHaveAttribute('data-state', 'unmet')
    await expect.element(rule('impersonal')).toHaveAttribute('data-refused', 'true')
    expect(assess).toHaveBeenCalledWith({
      payload: { token: 'link-token', password: 'zhang by the quiet sea' },
    })
    await page.getByRole('button', { name: '设置密码' }).click()
    expect(redeem).not.toHaveBeenCalled()

    await field.fill('quiet river stones')
    await expect.element(rule('impersonal')).toHaveAttribute('data-state', 'met')
    await expect.element(rule('unguessable')).toHaveAttribute('data-state', 'met')
    await page.getByLabelText('再次输入新密码').fill('a different password')
    await page.getByRole('button', { name: '设置密码' }).click()
    await expect.element(page.getByTestId('password-mismatch')).toBeInTheDocument()
    expect(redeem).not.toHaveBeenCalled()

    await page.getByLabelText('再次输入新密码').fill('quiet river stones')
    await page.getByRole('button', { name: '设置密码' }).click()
    await expect.element(page.getByTestId('reset-done')).toBeInTheDocument()
    expect(redeem).toHaveBeenCalledWith({
      payload: { token: 'link-token', password: 'quiet river stones' },
    })
  })

  it('says a link no longer works as the page opens, before anything is typed', async () => {
    const inspect = vi.fn(() => Effect.fail(apiError('AUTH_CHALLENGE_INVALID', undefined)))
    await renderScreen({
      client: client({
        auth: {
          createPasswordResetInspection: inspect,
          listLoginMethods: () =>
            Effect.succeed({
              tenant: null,
              methods: [],
              passwordRule: { minLength: 15, maxLength: 128 },
            }),
        },
      }),
      route: '/reset-password#token=spent-token',
      children: <ResetPasswordPage />,
    })
    await expect.element(page.getByTestId('reset-expired')).toBeInTheDocument()
    expect(inspect).toHaveBeenCalledWith({ payload: { token: 'spent-token' } })

    // and the way on from there is the form that sends a new one
    await page.getByRole('button', { name: '重新获取链接' }).click()
    await expect.element(page.getByLabelText('邮箱')).toBeInTheDocument()
    await expect.element(page.getByTestId('reset-expired')).not.toBeInTheDocument()
    expect(inspect).toHaveBeenCalledTimes(1)
  })
})

// handed over by whoever made the account, to somebody who has never been here
describe('a first password', () => {
  const opened = (stubs: Record<string, unknown>) =>
    renderScreen({
      client: client({ auth: stubs }),
      route: '/reset-password#token=first-token&first=1',
      children: <ResetPasswordPage />,
    })

  it('says whose account it is, sets it, and says what to sign in with', async () => {
    const redeem = vi.fn(() => Effect.succeed({ ok: true as const }))
    await opened({
      createPasswordResetInspection: () =>
        Effect.succeed({ ok: true as const, first: { email: 'dean@law.edu' } }),
      createPasswordResetAssessment: () =>
        Effect.succeed({ checks: { length: true, impersonal: true, unguessable: true } }),
      createPasswordResetRedemption: redeem,
    })
    const email = 'dean@law.edu'
    await expect.element(page.getByText(m.reset_firstHint({ email }))).toBeInTheDocument()
    // it was not asked for here, and nothing on the page says it was forgotten
    await expect
      .element(page.getByRole('heading', { level: 1 }))
      .toHaveTextContent(m.reset_firstTitle())
    await page.getByLabelText('新密码', { exact: true }).fill('quiet river stones')
    await page.getByLabelText('再次输入新密码').fill('quiet river stones')
    await page.getByRole('button', { name: '设置密码' }).click()
    await expect.element(page.getByTestId('reset-done')).toBeInTheDocument()
    await expect.element(page.getByText(m.reset_firstDoneBody({ email }))).toBeInTheDocument()
    expect(redeem).toHaveBeenCalledWith({
      payload: { token: 'first-token', password: 'quiet river stones' },
    })
  })

  it('offers no other link once it is spent: nobody can ask this page for one', async () => {
    await opened({
      createPasswordResetInspection: () =>
        Effect.fail(apiError('AUTH_CHALLENGE_INVALID', undefined)),
    })
    await expect.element(page.getByTestId('reset-expired')).toBeInTheDocument()
    await expect.element(page.getByText(m.reset_firstExpired())).toBeInTheDocument()
    expect(page.getByRole('button', { name: '重新获取链接' }).elements()).toHaveLength(0)
    await expect.element(page.getByText(m.reset_back())).toBeInTheDocument()
  })
})

describe('a link that confirms an email', () => {
  it('is taken up once, as the kind of link it is', async () => {
    const change = vi.fn(() => Effect.succeed({ ok: true as const }))
    const verify = vi.fn(() => Effect.succeed({ ok: true as const }))
    await renderScreen({
      client: client({
        auth: { createEmailChangeRedemption: change, createEmailVerificationRedemption: verify },
      }),
      route: '/confirm-email#purpose=change&token=move-token',
      children: <ConfirmEmailPage />,
    })
    const state = page.getByTestId('confirm-state')
    await expect.element(state).toHaveAttribute('data-state', 'done')
    await expect.element(state).toHaveAttribute('data-purpose', 'change')
    expect(change).toHaveBeenCalledTimes(1)
    expect(change).toHaveBeenCalledWith({ payload: { token: 'move-token' } })
    expect(verify).not.toHaveBeenCalled()
  })

  it('says a link without its token is incomplete, and asks nothing', async () => {
    const verify = vi.fn(() => Effect.succeed({ ok: true as const }))
    await renderScreen({
      client: client({ auth: { createEmailVerificationRedemption: verify } }),
      route: '/confirm-email',
      children: <ConfirmEmailPage />,
    })
    await expect.element(page.getByTestId('confirm-state')).toHaveAttribute('data-state', 'missing')
    expect(verify).not.toHaveBeenCalled()
  })
})
