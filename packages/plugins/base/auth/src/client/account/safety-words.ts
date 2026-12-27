import type { Own } from './own.ts'
import type { Safety } from './safety.ts'
import * as m from '#messages'

/** what there is to say of a score where the ways to raise it are not listed under it */
export const safetySays = (safety: Safety): string =>
  safety.steps.length === 0 ? m.safety_whole() : m.safety_some({ count: safety.steps.length })

/** what an address that is proven theirs is good for, to somebody who has not one yet */
export const emailGoodFor = (own: Pick<Own, 'email' | 'passwordStatus'>): string =>
  own.passwordStatus === 'unavailable'
    ? own.email === null
      ? m.safety_emailBindNotices()
      : m.safety_emailNotices()
    : own.email === null
      ? m.safety_emailBindPassword()
      : m.safety_emailPassword()
