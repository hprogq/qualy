import { useMemo } from 'react'
import { toast } from '@qualy/ui/toast'
import { useList } from '@qualy/web-i18n'
import { useApi, useApiMutation, useLeaveGuard } from '@qualy/web-runtime'
import { useTurned } from '@qualy/web-table/use-turned'
import { orgApi } from '../api.ts'
import { refusalWords } from '../refusal-words.ts'
import { type OrgRule, type OrgShape, standsBelow } from '../shape.ts'
import * as m from '#messages'

const keyOf = (rule: OrgRule) => `${rule.parentTypeId}|${rule.childTypeId}`

/**
 * Which kind may stand under which, with the changes that are not saved yet:
 * made in the table of all of them or on the page of one, they are the same
 * changes, and one bar saves them together.
 */
export const useRuleDrafts = (shape: OrgShape, refresh: () => Promise<unknown>) => {
  const api = useApi(orgApi)
  const listed = useList()
  const turned = useTurned()
  const { pairs, has } = turned
  const saved = useMemo(() => new Set(shape.rules.map(keyOf)), [shape.rules])
  const allowed = (parentTypeId: string, childTypeId: string) =>
    saved.has(keyOf({ parentTypeId, childTypeId })) !== has(parentTypeId, childTypeId)
  /** the rules as they would be, which is what a circle is judged by */
  const rules = [
    ...shape.rules.filter((rule) => !has(rule.parentTypeId, rule.childTypeId)),
    ...pairs
      .map(([parentTypeId, childTypeId]) => ({ parentTypeId, childTypeId }))
      .filter((rule) => !saved.has(keyOf(rule))),
  ]
  const allow = rules.filter((rule) => !saved.has(keyOf(rule)))
  const forbid = shape.rules.filter((rule) => has(rule.parentTypeId, rule.childTypeId))
  const change = useApiMutation({
    mutationFn: () => api.org.changeRules({ payload: { allow, forbid } }),
    onSuccess: () => {
      turned.drop()
      toast.success(m.rules_saved())
    },
    onError: (error) => {
      toast.error(refusalWords(error, listed))
    },
    onSettled: refresh,
  })
  const save = () =>
    change.mutateAsync().then(
      () => true,
      () => false,
    )
  useLeaveGuard({ when: turned.count > 0, onSave: save })
  return {
    turned,
    allowed,
    /** a kind cannot stand under itself, nor under one that stands below it */
    never: (parentTypeId: string, childTypeId: string) =>
      parentTypeId === childTypeId || standsBelow(rules, parentTypeId, childTypeId),
    added: allow.length,
    removed: forbid.length,
    saving: change.isPending,
    save,
  }
}

export type RuleDrafts = ReturnType<typeof useRuleDrafts>
