import { Effect, Option } from 'effect'
import { authTerms } from '@qualy/auth-contract/terms'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { assessmentTerms } from '@qualy/plugin-assessment/terms'
import { TenantSettings } from '@qualy/settings-contract/effect'
import { literal, render, text, type Text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import type { Note } from '../finding.ts'

// What the program found, said in the language of whoever reads it and in
// the words their institution has for things.

const m = messageRefs<typeof M>(import.meta.url)

const saying = (note: Note, identifier: Text): Text => {
  const { participant } = assessmentTerms
  switch (note._tag) {
    case 'said':
      return literal(note.words)
    case 'numberOnly':
      return text(m.note_numberOnly, { identifier, number: note.number })
    case 'clueOnly':
      return note.kind === ''
        ? text(m.note_clueAlone, { written: note.written })
        : text(m.note_clueOnly, { kind: note.kind, written: note.written })
    case 'unit':
      return text(m.note_unit, { participant, unit: note.unit })
    case 'role':
      return text(m.note_role, { participant, role: note.role })
    case 'unlisted':
      return text(m.note_unlisted, { participant })
    case 'elsewhere':
      return text(m.note_elsewhere, { participant })
    case 'nearly':
      return text(m.note_nearly, { name: note.name })
    case 'nobody':
      return text(m.note_nobody)
    case 'sum':
      return text(m.note_sum, { total: note.total, parts: note.parts.join(' + ') })
    case 'unverified':
      return text(m.note_unverified)
    case 'alsoThere':
      return text(m.note_alsoThere)
    case 'hardToRead':
      return text(m.note_hardToRead)
    case 'outOfRange':
      return text(m.note_outOfRange, { start: note.start, end: note.end })
    case 'lasted': {
      const { spans, limit, count, unit, says } = note
      const [first, ...others] = spans.map((span) => text(m.note_span, span))
      const said = {
        spans: others.reduce((before, next) => text(m.note_spans, { before, next }), first!),
        many: spans.length > 1 ? 'yes' : 'no',
        length: text(m.note_length, { count, unit }),
        says,
      }
      return limit === 'least' ? text(m.note_lastedLeast, said) : text(m.note_lastedMost, said)
    }
    case 'unrelated':
      return text(m.note_unrelated)
    case 'blank':
      return text(m.note_blank)
  }
}

export const sayingIn = Effect.fnUntraced(function* (tenantId: string, locale: SupportedLocale) {
  const settings = yield* Effect.serviceOption(TenantSettings)
  const identifier = literal(
    Option.isSome(settings)
      ? yield* settings.value.resolveTerm(tenantId, authTerms.businessNumber, locale)
      : authTerms.businessNumber.id,
  )
  return (note: Note | null) =>
    note === null ? null : render(saying(note, identifier), { locale })
})
