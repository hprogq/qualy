import { Schema } from 'effect'
import { AuditAction, AuditArea, auditChanges } from '@qualy/audit-contract/action'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

const formulasArea = AuditArea.define({
  id: 'formulas',
  name: text(m.audit_areaFormulas),
  order: 70,
})

// Only what leaves no other trace. Publication is deliberately absent: a
// published version IS the domain history - immutable row, publisher and
// instant on it - and history is not copied into the trail. So is saving the
// draft: every save that changes what is written leaves a draft revision
// holding all of it, with who saved it and when. What still leaves nothing
// behind is renaming a formula and archiving it, and those are here.

export const FormulaFunctionCreated = AuditAction.define({
  code: 'assessment.formula.create',
  target: 'assessment.formula',
  version: 1,
  area: formulasArea,
  name: text(m.audit_create),
  details: Schema.Struct({}),
})

/**
 * What a formula is called, or how it is described, changed.
 *
 * Not a draft revision - nothing that could be published moved - and the
 * function row keeps only the latest words, so the trail is the one record
 * that a formula was renamed and from what.
 */
export const FormulaFunctionDetailsChanged = AuditAction.define({
  code: 'assessment.formula.details.change',
  target: 'assessment.formula',
  version: 2,
  area: formulasArea,
  name: text(m.audit_detailsChange),
  fields: { name: text(m.audit_fieldName), description: text(m.audit_fieldDescription) },
  details: Schema.Struct({ changes: auditChanges }),
})

export const FormulaFunctionArchived = AuditAction.define({
  code: 'assessment.formula.archive',
  target: 'assessment.formula',
  version: 1,
  area: formulasArea,
  name: text(m.audit_archive),
  details: Schema.Struct({}),
})

/**
 * The audience a published version carries, changed.
 *
 * Worth recording because it leaves no other trace: the share rows say what
 * the audience IS now, and nothing says who widened it, or when somebody
 * took it back. A change that adds and removes nothing is not an act and is
 * not recorded.
 */
export const FormulaVersionSharingChanged = AuditAction.define({
  code: 'assessment.formula.sharing.change',
  target: 'assessment.formula',
  // the first version named the units by their ids alone
  version: 2,
  area: formulasArea,
  name: text(m.audit_sharingChange),
  fields: { added: text(m.audit_fieldSharedWith), removed: text(m.audit_fieldNoLongerShared) },
  details: Schema.Struct({
    versionId: Schema.String,
    addedOrgNodeIds: Schema.Array(Schema.String),
    removedOrgNodeIds: Schema.Array(Schema.String),
    changes: auditChanges,
  }),
})

/**
 * What a published version is called, or why it was made, changed.
 *
 * The publication itself is untouched - the same content and the same
 * program, under the same number, instant and publisher - so nothing about
 * the rule moved and no new version says otherwise. The version row keeps
 * only the latest words, which makes this the one record that it was ever
 * called something else.
 */
export const FormulaVersionInfoChanged = AuditAction.define({
  code: 'assessment.formula.version.info.change',
  target: 'assessment.formula',
  version: 2,
  area: formulasArea,
  name: text(m.audit_versionInfoChange),
  fields: { name: text(m.audit_fieldVersionName), notes: text(m.audit_fieldVersionNotes) },
  details: Schema.Struct({
    versionId: Schema.String,
    versionNo: Schema.Number,
    // both sides in full, and only for what actually moved: the version row
    // keeps the latest words alone, so anything this leaves out is gone
    changes: auditChanges,
  }),
})

/**
 * A draft-only formula, deleted.
 *
 * The one action here that leaves nothing at all: the row and its revisions
 * go, so the trail is the only account that it ever existed. A formula with
 * a publication is archived instead, and archiving has its own entry.
 */
export const FormulaFunctionDeleted = AuditAction.define({
  code: 'assessment.formula.delete',
  target: 'assessment.formula',
  version: 1,
  area: formulasArea,
  name: text(m.audit_delete),
  details: Schema.Struct({}),
})

export const FormulaFunctionRestored = AuditAction.define({
  code: 'assessment.formula.restore',
  target: 'assessment.formula',
  version: 1,
  area: formulasArea,
  name: text(m.audit_restore),
  details: Schema.Struct({}),
})

/**
 * A template forked into somebody's own draft.
 *
 * This IS how the new function came to exist, so it stands alone: recording
 * a creation beside it would say the same thing twice, and the row already
 * names who did it and what they got.
 */
export const FormulaTemplateCopied = AuditAction.define({
  code: 'assessment.formula.template.copy',
  target: 'assessment.formula',
  version: 1,
  area: formulasArea,
  name: text(m.audit_templateCopy),
  details: Schema.Struct({ sourceVersionId: Schema.String }),
})

export const formulaActions = [
  FormulaFunctionCreated,
  FormulaFunctionDetailsChanged,
  FormulaFunctionArchived,
  FormulaFunctionDeleted,
  FormulaFunctionRestored,
  FormulaVersionSharingChanged,
  FormulaVersionInfoChanged,
  FormulaTemplateCopied,
] as const
