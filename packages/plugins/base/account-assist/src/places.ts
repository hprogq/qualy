import { Assistant, type Ask } from '@qualy/plugin-assistant/plugin'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import { account } from './ability.ts'

// What is asked about first on the pages of one's own account.

const m = messageRefs<typeof M>(import.meta.url)

const safe: Ask = {
  icon: 'shield-check',
  label: text(m.ask_safe),
  says: text(m.ask_safeSays),
  hint: text(m.ask_safeHint),
}
const roles: Ask = { icon: 'id-card', label: text(m.ask_roles), hint: text(m.ask_rolesHint) }
const offers = () => text(m.here_account)

export const accountPlaces = Assistant.here(account, {
  'auth/account': { offers, asks: [safe, roles] },
  'auth/account-profile': { offers, asks: [roles] },
  'auth/account-security': { offers, asks: [safe] },
  'auth/account-activity': { offers, asks: [safe] },
  'rbac/account-roles': { offers, asks: [roles] },
})
