import { Effect } from 'effect'
import type { OwnAgreement } from '../../src/client/api.ts'
import { type FakeManifest, emptyManifest, fakeClient } from './screen.tsx'

/** a thing somebody is asked, and a server that takes what they say to it */

export const askedOf = (more: Partial<OwnAgreement> = {}): OwnAgreement => ({
  code: 'things.read',
  name: '读取资料',
  icon: 'box',
  told: {
    title: '读取资料使用协议',
    says: '读取后给出提示。',
    facts: [
      { name: '发送的内容', lines: [{ text: '姓名', fresh: false }] },
      { name: '保存期限', lines: [{ text: '三年', fresh: false }] },
    ],
    declined: '不影响使用',
    ends: '关闭后不再读取。',
    digest: 'now',
  },
  answer: null,
  answeredAt: null,
  holds: false,
  due: true,
  lapsed: false,
  ...more,
})

export const server = (first: readonly OwnAgreement[], manifest: Partial<FakeManifest> = {}) => {
  let all = first
  const sent: unknown[] = []
  const reads = { list: 0, lapsed: 0 }
  return {
    sent,
    reads,
    /** what is asked from now on */
    ask: (next: readonly OwnAgreement[]) => void (all = next),
    client: fakeClient({
      app: {
        getManifest: () =>
          Effect.succeed({ ...emptyManifest(), viewer: 'authenticated', ...manifest }),
      },
      agreements: {
        listSelfAgreements: () =>
          Effect.sync(() => {
            reads.list += 1
            return { agreements: all }
          }),
        getSelfAgreementsLapsed: () =>
          Effect.sync(() => {
            reads.lapsed += 1
            return { lapsed: all.some(({ lapsed }) => lapsed) }
          }),
        putSelfAgreement: ({
          params,
          payload,
        }: {
          params: { code: string }
          payload: { answer: 'agreed' | 'declined' | 'kept' }
        }) =>
          Effect.sync(() => {
            sent.push([params.code, payload])
            all = all.map((one) =>
              one.code === params.code
                ? {
                    ...one,
                    answer: payload.answer,
                    answeredAt: '2026-12-22T02:24:00.000Z',
                    holds: payload.answer !== 'declined',
                    due: false,
                    lapsed: false,
                  }
                : one,
            )
            return all.find(({ code }) => code === params.code)!
          }),
      },
    }),
  }
}
