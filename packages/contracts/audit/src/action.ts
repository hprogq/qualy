import { Schema } from 'effect'
import { type Text, TextSchema } from '@qualy/text'

/**
 * What a details schema may be: plain data in, plain JSON out, no services on
 * either side. The service channels are pinned to `never` so the writer can
 * encode any registered action without carrying an open requirement - and
 * because a details schema that needs a service to serialize is a sign the
 * event is holding live objects instead of a snapshot.
 */
export type AuditDetailsSchema = Schema.Codec<any, any, never, never>

// An audit action, declared by the plugin whose operation it records.
//
// The declaration is the allowlist: an event can only be recorded through a
// declared action, its details can only hold what the action's schema admits,
// and the version is written beside every row so a schema that later changes
// meaning does not silently reinterpret the JSON already stored under it.

/**
 * What part of the product an action belongs to, as a reader of the trail
 * looks for it: the people, the roles, the ways of signing in. Declared by the
 * plugin that owns the part, and shared by its actions.
 */
export interface AuditArea {
  readonly id: string
  readonly name: Text
  /** where it stands among the others */
  readonly order: number
}

export const AuditArea = { define: (area: AuditArea): AuditArea => area }

/**
 * What an operation changed, each with what it was and what it is, for a
 * details schema to hold under `changes`. What the fields are called is the
 * action's to say (`fields`); a side that says nothing is null. What a side
 * says is kept as it was called then - a name people gave - or, for something
 * the product itself has words for, as those words, said in the language of
 * whoever reads the record. A day is kept as a moment of it, and is the day
 * that moment falls on for them.
 */
const changedDay = Schema.Struct({ kind: Schema.Literal('day'), at: Schema.String })
const changeSide = Schema.NullOr(Schema.Union([Schema.String, changedDay, TextSchema]))
export const auditChanges = Schema.Array(
  Schema.Struct({ field: Schema.String, from: changeSide, to: changeSide }),
)
export type AuditChange = (typeof auditChanges.Type)[number]

export interface AuditAction<Details extends AuditDetailsSchema = AuditDetailsSchema> {
  readonly _tag: 'AuditAction'
  /** dotted, stable, and owned: `auth.user.disable` */
  readonly code: string
  /**
   * The kind of thing this action acts on - `auth.user`, `iam.role` - fixed
   * here rather than chosen per event, so every event of one action names the
   * same kind of target. Absent for actions that act on nothing in
   * particular (an export, a bulk import).
   */
  readonly target?: string
  /**
   * Bumped when the MEANING of the details changes, not when a field is
   * added compatibly. Rows store it, so a reader of old rows knows which
   * shape it is looking at; the history itself is never rewritten.
   */
  readonly version: number
  readonly area: AuditArea
  /** what a reader of the audit screen sees, rendered in that reader's language */
  readonly name: Text
  /** what the fields its details name are called, where they name any */
  readonly fields?: Readonly<Record<string, Text>>
  /**
   * What the person it happened to reads about it, in their own account's
   * activity, where the audit screen's name - an administrator's words for
   * an operation - would be the wrong voice. Only for an action on a person
   * (`target: PERSON_TARGET`); an action without one never reaches that
   * person's activity, which is how the trail stays the administrators'.
   */
  readonly subject?: Text
  /**
   * What may be recorded about this operation - and therefore what may not:
   * a credential has no field to arrive in. Encoded on write, so a value
   * that does not conform is refused before it reaches a row.
   */
  readonly details: Details
}

export const AuditAction = {
  define: <Details extends AuditDetailsSchema>(options: {
    readonly code: string
    readonly target?: string
    readonly version: number
    readonly area: AuditArea
    readonly name: Text
    readonly fields?: Readonly<Record<string, Text>>
    readonly subject?: Text
    readonly details: Details
  }): AuditAction<Details> => ({ _tag: 'AuditAction', ...options }),
}

/** the target kind of an action on a person: the only kind a subject voice is for */
export const PERSON_TARGET = 'auth.user'
