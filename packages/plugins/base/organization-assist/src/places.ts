import { Assistant, type Ask } from '@qualy/plugin-assistant/plugin'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import { directory } from './ability.ts'

// What is asked about first on the pages of the organization.

const m = messageRefs<typeof M>(import.meta.url)

const why: Ask = {
  icon: 'search-check',
  label: text(m.ask_why),
  hint: text(m.ask_whyHint),
  fill: text(m.ask_whyFill),
}
const may: Ask = { icon: 'shield-check', label: text(m.ask_may), hint: text(m.ask_mayHint) }
const who: Ask = {
  icon: 'id-card',
  label: text(m.ask_who),
  hint: text(m.ask_whoHint),
  fill: text(m.ask_whoFill),
}
const duties: Ask = { icon: 'users', label: text(m.ask_duties), hint: text(m.ask_dutiesHint) }

export const directoryPlaces = Assistant.here(directory, {
  'auth/users': { offers: () => text(m.here_people), asks: [why, who] },
  'auth.user': { offers: () => text(m.here_person), asks: [may, why] },
  'org/page': { offers: () => text(m.here_units), asks: [who] },
  'org.node': { offers: (name) => text(m.here_unit, { name }), asks: [duties] },
  'rbac/roles': { offers: () => text(m.here_roles), asks: [who, why] },
})
