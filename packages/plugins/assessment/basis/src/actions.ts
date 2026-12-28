import { Schema } from 'effect'
import { AuditAction, AuditArea, auditChanges } from '@qualy/audit-contract/action'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

const area = AuditArea.define({ id: 'charters', name: text(m.audit_area), order: 75 })

// Only what leaves no other trace. An edition says by itself who published
// it and when, and every clause who changed it: that is the history of the
// charter, and history is not copied into the trail. Who it is offered to,
// and that it was taken out of force or out of the library, is said here.

export const CharterSharingChange = AuditAction.define({
  code: 'assessment.charter.sharing.change',
  target: 'assessment.charter',
  version: 1,
  area,
  name: text(m.audit_sharing),
  fields: { added: text(m.audit_fieldAdded), removed: text(m.audit_fieldRemoved) },
  details: Schema.Struct({
    addedOrgNodeIds: Schema.Array(Schema.String),
    removedOrgNodeIds: Schema.Array(Schema.String),
    changes: auditChanges,
  }),
})

export const CharterOpened = AuditAction.define({
  code: 'assessment.charter.original.change',
  target: 'assessment.charter',
  version: 1,
  area,
  name: text(m.audit_original),
  details: Schema.Struct({ open: Schema.Boolean }),
})

export const CharterWithdrawn = AuditAction.define({
  code: 'assessment.charter.withdraw',
  target: 'assessment.charter',
  version: 1,
  area,
  name: text(m.audit_withdraw),
  details: Schema.Struct({}),
})

export const CharterReinstated = AuditAction.define({
  code: 'assessment.charter.reinstate',
  target: 'assessment.charter',
  version: 1,
  area,
  name: text(m.audit_reinstate),
  details: Schema.Struct({}),
})

/** an edition nobody published was taken away, and the charter with it where it was its only one */
export const CharterDropped = AuditAction.define({
  code: 'assessment.charter.drop',
  target: 'assessment.charter',
  version: 1,
  area,
  name: text(m.audit_drop),
  details: Schema.Struct({ edition: Schema.Number }),
})

const dictionaries = AuditArea.define({
  id: 'dictionaries',
  name: text(m.dictionary_area),
  order: 76,
})

export const DictionarySharingChange = AuditAction.define({
  code: 'assessment.dictionary.sharing.change',
  target: 'assessment.dictionary',
  version: 1,
  area: dictionaries,
  name: text(m.dictionary_sharing),
  fields: { added: text(m.audit_fieldAdded), removed: text(m.audit_fieldRemoved) },
  details: Schema.Struct({
    addedOrgNodeIds: Schema.Array(Schema.String),
    removedOrgNodeIds: Schema.Array(Schema.String),
    changes: auditChanges,
  }),
})

export const DictionaryWithdrawn = AuditAction.define({
  code: 'assessment.dictionary.withdraw',
  target: 'assessment.dictionary',
  version: 1,
  area: dictionaries,
  name: text(m.dictionary_withdraw),
  details: Schema.Struct({}),
})

export const DictionaryReinstated = AuditAction.define({
  code: 'assessment.dictionary.reinstate',
  target: 'assessment.dictionary',
  version: 1,
  area: dictionaries,
  name: text(m.dictionary_reinstate),
  details: Schema.Struct({}),
})

/** one nobody ever published was taken away, with everything in it */
export const DictionaryDropped = AuditAction.define({
  code: 'assessment.dictionary.drop',
  target: 'assessment.dictionary',
  version: 1,
  area: dictionaries,
  name: text(m.dictionary_drop),
  details: Schema.Struct({ rows: Schema.Number }),
})

export const basisActions = [
  CharterSharingChange,
  CharterOpened,
  CharterWithdrawn,
  CharterReinstated,
  CharterDropped,
  DictionarySharingChange,
  DictionaryWithdrawn,
  DictionaryReinstated,
  DictionaryDropped,
] as const
