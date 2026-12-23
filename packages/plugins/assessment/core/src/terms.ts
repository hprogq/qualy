import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as Terms from '#messages'

const terms = messageRefs<typeof Terms>(import.meta.url)
export const assessmentTerms = {
  'score group': text(terms.term_scoreGroup),
  recognition: text(terms.term_recognition),
  entry: text(terms.permissionGroup_entry),
  item: text(terms.person_columnItem),
  batch: text(terms.batch_title),
  participant: text(terms.phase_scopePeople),
  reviewer: text(terms.term_reviewer),
  draft: text(terms.status_draft),
  unpublished: text(terms.items_statusDraft),
}
