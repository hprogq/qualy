import { Schema } from 'effect'
import { uuidInput } from '@qualy/api-kit/schema'
import { isProposed } from '@qualy/ui-contract'
import { DRAFT, draftKey } from './question-keys.ts'

// What of the questions of a round somebody reads, kept in the address of the
// page: all of them, one group, one question, what was changed about them, or
// a question on the pages it is set up on.
//
// A question that was never saved has no page to be read on: its address opens
// where it is set up. One that somebody else proposes has both, for as long as
// it is proposed. An older address names the part of the form it was about,
// and opens the page that part is on now.

/** the pages a question is set up on; in the hand they are led to from one of their own */
export const SETUP_PANELS = [
  'home',
  'basics',
  'scoring',
  'fields',
  'review',
  'basis',
  'versions',
] as const
export type SetupPanel = (typeof SETUP_PANELS)[number]

/** what the parts of the form were called where they stood one under another */
const ONCE: Readonly<Record<string, SetupPanel>> = {
  form: 'fields',
  escalation: 'review',
  rules: 'review',
}

const panelOf = (said: string): SetupPanel | null =>
  SETUP_PANELS.find((panel) => panel === said) ?? ONCE[said] ?? null

/** what the list of all the questions is narrowed to by how they stand */
export const PAPER_TABS = ['all', 'unused', 'stopped', 'due'] as const
export type PaperTab = (typeof PAPER_TABS)[number]

export type PaperPlace =
  | { readonly view: 'all'; readonly tab: PaperTab }
  | { readonly view: 'record' }
  | { readonly view: 'group'; readonly groupId: string }
  | { readonly view: 'question'; readonly itemId: string }
  /** one the round does not have, read as whoever proposes it brings it */
  | { readonly view: 'proposed'; readonly id: string }
  | {
      readonly view: 'setup'
      /** the question's id, or the name it is composed under */
      readonly question: string
      readonly panel: SetupPanel
      /** the group a question that was never saved is made in */
      readonly into: string
    }

const isId = Schema.is(uuidInput)

/** the place an address names; what it cannot mean is left out of it */
export const paperPlaceOf = (read: (key: string) => string | null | undefined): PaperPlace => {
  const said = (key: string) => read(key) ?? ''
  const [question, group, panel] = [said('question'), said('group'), panelOf(said('panel'))]
  if (question.startsWith(DRAFT))
    return { view: 'setup', question, panel: panel ?? 'home', into: isId(group) ? group : '' }
  if (isProposed(question))
    return panel === null
      ? { view: 'proposed', id: question }
      : { view: 'setup', question: draftKey(question), panel, into: '' }
  if (question !== '')
    return panel === null
      ? { view: 'question', itemId: question }
      : { view: 'setup', question, panel, into: '' }
  if (isId(group)) return { view: 'group', groupId: group }
  if (said('view') === 'record') return { view: 'record' }
  return { view: 'all', tab: PAPER_TABS.find((tab) => tab === said('tab')) ?? 'all' }
}
