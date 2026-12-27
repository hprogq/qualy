import { Schema } from 'effect'
import { AuditAction, AuditArea, auditChanges } from '@qualy/audit-contract/action'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

const unitsArea = AuditArea.define({ id: 'units', name: text(m.audit_areaUnits), order: 10 })
const typesArea = AuditArea.define({ id: 'unit-types', name: text(m.audit_areaTypes), order: 20 })

// The organization domain's audit actions: pure constants, like
// ./permissions. A structure is remembered nowhere else once it has changed -
// a unit renamed or moved keeps no trace of what it was - so an event says
// what a unit was called or stood under before, by name, beside the ids.

const id = Schema.String

/** what a unit's fields are called, wherever an event names one */
const unitFields = {
  name: text(m.audit_fieldName),
  parent: text(m.audit_fieldParent),
  type: text(m.audit_fieldType),
  sortOrder: text(m.audit_fieldOrder),
}

export const NodeCreated = AuditAction.define({
  code: 'org.node.create',
  target: 'org.node',
  version: 2,
  area: unitsArea,
  name: text(m.audit_nodeCreate),
  fields: unitFields,
  details: Schema.Struct({ parentId: id, orgTypeId: id, changes: auditChanges }),
})

export const NodeUpdated = AuditAction.define({
  code: 'org.node.update',
  target: 'org.node',
  version: 2,
  area: unitsArea,
  name: text(m.audit_nodeUpdate),
  fields: unitFields,
  details: Schema.Struct({ changes: auditChanges }),
})

/** the order of what stands under a unit; the target is the unit itself */
export const ChildrenOrdered = AuditAction.define({
  code: 'org.node.order',
  target: 'org.node',
  version: 1,
  area: unitsArea,
  name: text(m.audit_nodeOrder),
  details: Schema.Struct({}),
})

export const NodeMoved = AuditAction.define({
  code: 'org.node.move',
  target: 'org.node',
  version: 2,
  area: unitsArea,
  name: text(m.audit_nodeMove),
  fields: unitFields,
  details: Schema.Struct({ fromParentId: id, toParentId: id, changes: auditChanges }),
})

export const NodeRetyped = AuditAction.define({
  code: 'org.node.retype',
  target: 'org.node',
  version: 2,
  area: unitsArea,
  name: text(m.audit_nodeRetype),
  fields: unitFields,
  details: Schema.Struct({ fromOrgTypeId: id, toOrgTypeId: id, changes: auditChanges }),
})

export const NodeDeleted = AuditAction.define({
  code: 'org.node.delete',
  target: 'org.node',
  version: 1,
  area: unitsArea,
  name: text(m.audit_nodeDelete),
  details: Schema.Struct({}),
})

export const NodeRestored = AuditAction.define({
  code: 'org.node.restore',
  target: 'org.node',
  version: 1,
  area: unitsArea,
  name: text(m.audit_nodeRestore),
  details: Schema.Struct({}),
})

export const TypeCreated = AuditAction.define({
  code: 'org.type.create',
  target: 'org.type',
  version: 1,
  area: typesArea,
  name: text(m.audit_typeCreate),
  details: Schema.Struct({}),
})

export const TypeUpdated = AuditAction.define({
  code: 'org.type.update',
  target: 'org.type',
  version: 2,
  area: typesArea,
  name: text(m.audit_typeUpdate),
  fields: { name: text(m.audit_fieldName) },
  details: Schema.Struct({ changes: auditChanges }),
})

export const TypeDeleted = AuditAction.define({
  code: 'org.type.delete',
  target: 'org.type',
  version: 1,
  area: typesArea,
  name: text(m.audit_typeDelete),
  details: Schema.Struct({}),
})

export const RulePut = AuditAction.define({
  code: 'org.type-rule.update',
  target: 'org.type-rule',
  version: 1,
  area: typesArea,
  name: text(m.audit_rulePut),
  details: Schema.Struct({ parentTypeId: id, childTypeId: id }),
})

export const RuleDeleted = AuditAction.define({
  code: 'org.type-rule.delete',
  target: 'org.type-rule',
  version: 1,
  area: typesArea,
  name: text(m.audit_ruleDelete),
  details: Schema.Struct({ parentTypeId: id, childTypeId: id }),
})

/** the structure taken out as a file */
export const StructureExported = AuditAction.define({
  code: 'org.structure.export',
  version: 1,
  area: unitsArea,
  name: text(m.audit_structureExport),
  details: Schema.Struct({ units: Schema.Number }),
})

export const orgActions = [
  NodeCreated,
  NodeUpdated,
  ChildrenOrdered,
  NodeMoved,
  NodeRetyped,
  NodeDeleted,
  NodeRestored,
  TypeCreated,
  TypeUpdated,
  TypeDeleted,
  RulePut,
  RuleDeleted,
  StructureExported,
] as const
