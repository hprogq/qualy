import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { RuleDeleted, RulePut } from '../actions.ts'
import { actorOf, type OrgBasics } from './basics.ts'
import {
  countTypes,
  deleteRule,
  insertRule,
  listRules,
  ruleExists,
  ruleInUse,
  ruleWouldCycle,
} from './db.ts'
import type { OrgDeps } from './deps.ts'
import {
  type DeleteRuleError,
  type PutRuleError,
  RuleCycle,
  RuleInUse,
  RuleInvalid,
  RuleNotFound,
  TypeNotFound,
} from './errors.ts'
import type { RuleRow } from './model.ts'

// Which kind of unit may stand under which.

export interface Rules {
  readonly listRules: (
    tenantId: string,
    as: Principal,
  ) => Effect.Effect<readonly RuleRow[], AccessDenied>
  readonly putRule: (
    tenantId: string,
    parentTypeId: string,
    childTypeId: string,
    as: Principal,
  ) => Effect.Effect<void, PutRuleError>
  readonly deleteRule: (
    tenantId: string,
    parentTypeId: string,
    childTypeId: string,
    as: Principal,
  ) => Effect.Effect<void, DeleteRuleError>
}

export const makeRules = (deps: OrgDeps, { writeAtRoot }: OrgBasics): Rules => {
  const { withDb, rbac, audit } = deps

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

    // idempotent by design: the pair identifies the rule, so repeating the
    // request converges on the same state instead of reporting a conflict
    putRule: Effect.fn('Org.putRule')(function* (
      tenantId: string,
      parentTypeId: string,
      childTypeId: string,
      as: Principal,
    ) {
      yield* writeAtRoot(tenantId, as, () =>
        Effect.gen(function* () {
          if (parentTypeId === childTypeId) return yield* new RuleInvalid()
          if (yield* ruleExists(tenantId, parentTypeId, childTypeId)) return
          const counted = yield* countTypes(tenantId, [parentTypeId, childTypeId])
          if (counted !== 2) return yield* new TypeNotFound()
          if (yield* ruleWouldCycle(tenantId, parentTypeId, childTypeId)) {
            return yield* new RuleCycle()
          }
          yield* insertRule({ tenantId, parentTypeId, childTypeId })
          yield* audit.record(RulePut, {
            tenantId,
            actor: actorOf(as),
            target: { id: `${parentTypeId}/${childTypeId}` },
            details: { parentTypeId, childTypeId },
          })
        }),
      )
    }),

    deleteRule: Effect.fn('Org.deleteRule')(function* (
      tenantId: string,
      parentTypeId: string,
      childTypeId: string,
      as: Principal,
    ) {
      yield* writeAtRoot(tenantId, as, () =>
        Effect.gen(function* () {
          if (!(yield* ruleExists(tenantId, parentTypeId, childTypeId))) {
            return yield* new RuleNotFound()
          }
          if (yield* ruleInUse(tenantId, parentTypeId, childTypeId)) return yield* new RuleInUse()
          yield* deleteRule(tenantId, parentTypeId, childTypeId)
          yield* audit.record(RuleDeleted, {
            tenantId,
            actor: actorOf(as),
            target: { id: `${parentTypeId}/${childTypeId}` },
            details: { parentTypeId, childTypeId },
          })
        }),
      )
    }),
  }
}
