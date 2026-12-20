import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type { LlmPurpose } from '@qualy/plugin-llm/plugin'
import type * as M from '#messages'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

// What assist calls a model for, as the institution is told in the notice
// it confirms before turning models on.

/** questions proposed from a rule text or a picture of one */
export const ITEM_PROPOSAL = 'assessment-assist.item-proposal'

/**
 * A scoring formula reviewed, changed or repaired for its author. Declared to
 * the gateway only once the feature is complete: a new purpose changes what
 * an institution confirmed, and asks it to confirm again.
 */
export const FORMULA_CANDIDATE = 'assessment-assist.formula-candidate'

export const purposes: readonly LlmPurpose[] = [
  {
    code: ITEM_PROPOSAL,
    // a tenant's own rules: not about anybody, and not published by anybody
    dataClass: 'tenant_content',
    label: text(m.purpose_itemProposal),
    description: text(m.purpose_itemProposalDescription),
  },
]
