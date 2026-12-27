import { Schema } from 'effect'
import { AuditAction, AuditArea, auditChanges } from '@qualy/audit-contract/action'
import { literal, text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

const termsArea = AuditArea.define({ id: 'terms', name: text(m.audit_areaTerms), order: 110 })

// The settings domain's audit actions. A term is a word a whole institution
// reads, and what it was before is kept nowhere else: the event says both.

export const TermOverrideUpdated = AuditAction.define({
  code: 'settings.term.update',
  target: 'settings.term',
  // the first version named the languages alone
  version: 2,
  area: termsArea,
  name: text(m.audit_termUpdate),
  fields: { 'zh-CN': literal('简体中文'), 'en-US': literal('English') },
  details: Schema.Struct({ changes: auditChanges }),
})

export const settingsActions = [TermOverrideUpdated] as const
