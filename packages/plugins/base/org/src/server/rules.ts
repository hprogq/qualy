import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { RuleDeleted, RulePut } from '../actions.ts'
import { actorOf, type OrgBasics } from './basics.ts'
import {
  deleteRule,
  insertRule,
  listRules,
  listTypes,
  ruleExists,
  ruleInUse,
  ruleWouldCycle,
} from './db.ts'
import type { OrgDeps } from './deps.ts'
import { type ChangeRulesError, RuleCycle, RuleInUse, RuleInvalid, TypeNotFound } from './errors.ts'
import type { RuleRow } from './model.ts'

// Which kind of unit may stand under which.

export interface RuleChanges {
  readonly allow: readonly RuleRow[]
  readonly forbid: readonly RuleRow[]
}

export interface Rules {
  readonly listRules: (
    tenantId: string,
    as: Principal,
  ) => Effect.Effect<readonly RuleRow[], AccessDenied>
  readonly changeRules: (
    tenantId: string,
    changes: RuleChanges,
    as: Principal,
  ) => Effect.Effect<void, ChangeRulesError>
}

const keyOf = (rule: RuleRow) => `${rule.parentTypeId}/${rule.childTypeId}`
const once = (rules: readonly RuleRow[]) => [
  ...new Map(rules.map((rule) => [keyOf(rule), rule])).values(),
]

/** the changes themselves, inside a write that already holds the lock and the authority */
export const writeRules = (audit: OrgDeps['audit']) =>
  Effect.fn('Org.writeRules')(function* (tenantId: string, changes: RuleChanges, as: Principal) {
    const names = new Map((yield* listTypes(tenantId)).map((type) => [type.id, type.name]))
    const event = (rule: RuleRow) => ({
      tenantId,
      actor: actorOf(as),
      target: {
        id: keyOf(rule),
        label: `${names.get(rule.parentTypeId) ?? ''} / ${names.get(rule.childTypeId) ?? ''}`,
      },
      details: { parentTypeId: rule.parentTypeId, childTypeId: rule.childTypeId },
    })
    // What is taken away goes first: a pair turned round is one change to
    // whoever makes it, and allowing the new way first would close a circle
    // with the old one.
    const gone: RuleRow[] = []
    for (const rule of once(changes.forbid)) {
      const { parentTypeId, childTypeId } = rule
      // a rule that is not there is already as asked for
      if (!(yield* ruleExists(tenantId, parentTypeId, childTypeId))) continue
      if (yield* ruleInUse(tenantId, parentTypeId, childTypeId)) {
        return yield* new RuleInUse({ parentTypeId, childTypeId })
      }
      yield* deleteRule(tenantId, parentTypeId, childTypeId)
      gone.push(rule)
    }
    const made: RuleRow[] = []
    for (const rule of once(changes.allow)) {
      const { parentTypeId, childTypeId } = rule
      if (parentTypeId === childTypeId) return yield* new RuleInvalid()
      if (!names.has(parentTypeId) || !names.has(childTypeId)) return yield* new TypeNotFound()
      if (yield* ruleExists(tenantId, parentTypeId, childTypeId)) continue
      if (yield* ruleWouldCycle(tenantId, parentTypeId, childTypeId)) {
        return yield* new RuleCycle()
      }
      yield* insertRule({ tenantId, parentTypeId, childTypeId })
      made.push(rule)
    }
    yield* audit.recordAll(RuleDeleted, gone.map(event))
    yield* audit.recordAll(RulePut, made.map(event))
  })

export const makeRules = (deps: OrgDeps, { writeAtRoot }: OrgBasics): Rules => {
  const { withDb, rbac, audit } = deps
  const write = writeRules(audit)

  return {
    listRules: (tenantId: string, as: Principal) =>
      withDb(
        Effect.gen(function* () {
          if (!(yield* rbac.hasPermission(as, 'org.tree.read'))) {
            return yield* new AccessDenied({ reason: 'cannot read the organization' })
          }
          return yield* listRules(tenantId).pipe(Effect.orDie)
        }).pipe(Effect.withSpan('Org.listRules')),
      ),

    // Every change of one saving, or none of them. Idempotent: a pair already
    // as asked for is no change, so a request sent twice converges.
    changeRules: Effect.fn('Org.changeRules')(function* (
      tenantId: string,
      changes: RuleChanges,
      as: Principal,
    ) {
      yield* writeAtRoot(tenantId, as, () => write(tenantId, changes, as))
    }),
  }
}
