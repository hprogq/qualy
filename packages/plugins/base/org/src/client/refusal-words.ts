import type { Effect } from 'effect'
import type { ClientOf } from '@qualy/web-runtime/api'
import type { UseCaseApiFailure } from '@qualy/web-i18n'
import type { orgApi } from './api.ts'
import * as m from '#messages'

type Calls = ClientOf<typeof orgApi>['org']
/** every way one of the organization's calls refuses something; a new one does not compile until it is worded */
export type OrgRefusal = UseCaseApiFailure<Effect.Error<ReturnType<Calls[keyof Calls]>>>

/** `listed` is the document's own way of putting names one after another (`useList`) */
export const refusalWords = (
  refusal: OrgRefusal,
  listed: (names: readonly string[]) => string,
): string => {
  switch (refusal._tag) {
    case 'ORG_NODE_NOT_FOUND':
      return m.error_nodeNotFound()
    case 'ORG_NODE_CONFLICT':
      return refusal.names.length === 0
        ? m.error_nodeConflict()
        : m.error_namesTaken({ names: listed(refusal.names) })
    case 'ORG_NODE_IN_USE':
      return m.error_nodeInUse()
    case 'ORG_NODE_IS_ROOT':
      return m.error_nodeIsRoot()
    case 'ORG_NODE_HAS_CHILDREN':
      return m.error_nodeHasChildren()
    case 'ORG_NODE_PARENT_DELETED':
      return m.error_nodeParentDeleted()
    case 'ORG_NODE_RULE_VIOLATION':
      return m.error_ruleViolation()
    case 'ORG_NODE_INVALID_MOVE':
      return m.error_invalidMove()
    case 'ORG_NODE_PLACEMENT_INCOMPATIBLE':
      return m.error_placementIncompatible({ count: refusal.userCount })
    case 'ORG_NODE_ASSIGNMENT_INCOMPATIBLE':
      return m.error_assignmentIncompatible({ count: refusal.assignmentCount })
    case 'ORG_TYPE_NOT_FOUND':
      return m.error_typeNotFound()
    case 'ORG_TYPE_CONFLICT':
      return m.error_typeConflict()
    case 'ORG_TYPE_IN_USE':
      return m.error_typeInUse()
    case 'ORG_RULE_INVALID':
    case 'ORG_RULE_CYCLE':
      return m.error_ruleCycle()
    case 'ORG_RULE_IN_USE':
      return m.error_ruleInUse()
  }
}
