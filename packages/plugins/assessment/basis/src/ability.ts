import { Ai } from '@qualy/plugin-llm/plugin'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// What a model does for the library of regulations, as an institution is told
// of it before it opens it. Everything here works without it: a file that
// brings its words is read, cut, searched and referred to by programs alone.

const m = messageRefs<typeof M>(import.meta.url)

export const LIBRARY = 'assessment.library'

const FILES = 'library.files'
const ITEMS = 'library.items'

export const STEPS = [
  /** copies a page that has no words of its own */
  { id: 'read', kind: 'chat', data: [FILES] },
  /** copies it once more, and says where on the page each line stands */
  { id: 'locate', kind: 'chat', data: [FILES], optional: true },
  /** says what a file is called and what each of its clauses is about */
  { id: 'name', kind: 'chat', data: [FILES] },
  /** puts passages nobody numbered in order, for somebody to confirm */
  { id: 'tidy', kind: 'chat', data: [FILES] },
  /** picks the clauses a question is judged by, and drafts points out of them */
  { id: 'draft', kind: 'chat', data: [FILES, ITEMS] },
  /** places a clause among all others by what it means */
  { id: 'place', kind: 'embedding', data: [FILES, ITEMS], optional: true },
  /** puts what was found in the order in which it answers */
  { id: 'order', kind: 'rerank', data: [FILES, ITEMS], optional: true },
] as const
export type StepId = (typeof STEPS)[number]['id']

export const keepingBooks = Ai.capability({
  code: LIBRARY,
  name: text(m.ability_name),
  icon: 'scroll-text',
  purpose: { id: 'library.purpose', label: text(m.ability_purpose) },
  data: [
    { id: FILES, label: text(m.ability_files), class: 'tenant_content' },
    { id: ITEMS, label: text(m.ability_items), class: 'tenant_content' },
  ],
  retention: [{ id: 'library.kept', label: text(m.ability_kept), duration: 'P3Y' }],
  steps: STEPS,
})
