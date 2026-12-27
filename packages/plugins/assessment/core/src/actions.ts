import { Schema } from 'effect'
import { AuditAction, AuditArea } from '@qualy/audit-contract/action'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

const roundsArea = AuditArea.define({ id: 'rounds', name: text(m.audit_areaRounds), order: 80 })
const exportsArea = AuditArea.define({
  id: 'round-exports',
  name: text(m.audit_areaExports),
  order: 100,
})

// The assessment domain's audit actions - deliberately few. Nearly every
// administrative write here already leaves a domain-history row with its
// actor (config revisions, lifecycle events, phase events, roster imports),
// and the design rule is that history is not copied into the trail. What is
// declared here is exactly what leaves no trace at all: a batch coming into
// existence, a draft leaving it, and a copy of its claims being taken away.

export const BatchCreated = AuditAction.define({
  code: 'assessment.batch.create',
  target: 'assessment.batch',
  version: 1,
  area: roundsArea,
  name: text(m.audit_batchCreate),
  details: Schema.Struct({ scopeNodeCount: Schema.Number }),
})

export const BatchDeleted = AuditAction.define({
  code: 'assessment.batch.delete',
  target: 'assessment.batch',
  version: 1,
  area: roundsArea,
  name: text(m.audit_batchDelete),
  details: Schema.Struct({}),
})

/** a copy of the round's claims, or of what reviewers did with them, left the system */
export const ClaimsExported = AuditAction.define({
  code: 'assessment.claims.export',
  target: 'assessment.batch',
  version: 1,
  area: exportsArea,
  name: text(m.audit_claimsExport),
  details: Schema.Struct({
    of: Schema.Literals(['claims', 'acts']),
    rows: Schema.Number,
    /** with the acts of review on every claim */
    course: Schema.Boolean,
  }),
})

/** a copy of what the office recorded in a round left the system, and how much of it */
export const OfficeRecordsExported = AuditAction.define({
  code: 'assessment.records.export',
  target: 'assessment.batch',
  version: 1,
  area: exportsArea,
  name: text(m.audit_officeExport),
  details: Schema.Struct({ rows: Schema.Number }),
})

/** a copy of who may do what in the round left the system */
export const AccessExported = AuditAction.define({
  code: 'assessment.access.export',
  target: 'assessment.batch',
  version: 1,
  area: exportsArea,
  name: text(m.audit_accessExport),
  details: Schema.Struct({
    /** how many people, and how many appointments of the round's own */
    people: Schema.Number,
    temporary: Schema.Number,
    /** with who reviews at which step */
    duties: Schema.Boolean,
    /** and with what was done about any of it */
    acts: Schema.Boolean,
  }),
})

/** a copy of the round's roster left the system, with as much beside each name */
export const RosterExported = AuditAction.define({
  code: 'assessment.roster.export',
  target: 'assessment.batch',
  version: 1,
  area: exportsArea,
  name: text(m.audit_rosterExport),
  details: Schema.Struct({
    people: Schema.Number,
    /** with what everybody comes to */
    points: Schema.Boolean,
    /** question by question */
    items: Schema.Boolean,
    /** and how far what they handed in has got */
    claims: Schema.Boolean,
  }),
})

/** a copy of the round's statistics left the system: which of them, and over how many people */
export const StatisticsExported = AuditAction.define({
  code: 'assessment.statistics.export',
  target: 'assessment.batch',
  version: 1,
  area: exportsArea,
  name: text(m.audit_statisticsExport),
  details: Schema.Struct({
    people: Schema.Number,
    scores: Schema.Boolean,
    items: Schema.Boolean,
    reviews: Schema.Boolean,
  }),
})

export const assessmentActions = [
  BatchCreated,
  BatchDeleted,
  AccessExported,
  ClaimsExported,
  OfficeRecordsExported,
  RosterExported,
  StatisticsExported,
] as const
