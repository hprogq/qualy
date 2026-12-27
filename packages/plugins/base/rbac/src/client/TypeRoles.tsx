'use client'
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ConfirmDialog } from '@qualy/ui/admin'
import { FolioPart } from '@qualy/ui/folio'
import { Skeleton } from '@qualy/ui/skeleton'
import { toast } from '@qualy/ui/toast'
import type { UserTypePartContext } from '@qualy/ui-contract'
import * as commonMessages from '@qualy/web-i18n/messages'
import {
  useApi,
  useApiMutation,
  useApiQuery,
  useHeldDraft,
  usePageNavigate,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { TickCards } from '@qualy/web-table/tick-cards'
import { useTurned } from '@qualy/web-table/use-turned'
import { accessApi } from './api.ts'
import { roleRefusalWords } from './rules/refusal-words.ts'
import { holdable, isKept, NO_CHANGES, peopleOf, type Role } from './rules/role-rules.ts'
import * as m from '#messages'

// Which roles a kind of person may hold, on the page of that kind: the other
// side of what a role's own conditions say, and the same ticks. What is
// changed waits for the bar of the page it stands on.

const PART = 'rbac/roles'

export default function TypeRoles({
  context: { userTypeId, name, hold },
}: {
  context: UserTypePartContext
}) {
  const query = useApiQuery(accessApi)
  const api = useApi(accessApi)
  const queries = useQueryClient()
  const go = usePageNavigate()
  const read = useQuery(query.access.getRoleRules.queryOptions())
  const { has, turn, pairs, count, drop } = useTurned()
  const [held, setHeld] = useState<Role | null>(null)
  const roles = (read.data?.roles ?? []).filter((role) => !isKept(role) && role.status === 'active')
  const change = useApiMutation({
    mutationFn: () => {
      const turned = pairs.map(([roleId]) => ({ roleId, userTypeId }))
      const was = (roleId: string) =>
        roles.some((role) => role.id === roleId && holdable(role, userTypeId))
      return api.access.changeRoleRules({
        payload: {
          ...NO_CHANGES,
          userTypes: {
            allow: turned.filter(({ roleId }) => !was(roleId)),
            forbid: turned.filter(({ roleId }) => was(roleId)),
            everybody: [],
          },
        },
      })
    },
    onSuccess: drop,
    onError: (error) => {
      toast.error(roleRefusalWords(error))
    },
    onSettled: () =>
      Promise.all([
        queries.invalidateQueries({ queryKey: query.access.key() }),
        queries.invalidateQueries({ queryKey: ['audit'] }),
      ]),
  })
  useHeldDraft(hold, PART, {
    count,
    says: m.typeRoles_changed({ count }),
    save: () =>
      change.mutateAsync().then(
        () => true,
        () => false,
      ),
    drop,
  })
  if (read.isError && read.data === undefined) return null
  if (read.data === undefined) {
    return (
      <FolioPart ruled name={m.typeRoles_title()}>
        <Skeleton height={44} />
      </FolioPart>
    )
  }
  if (roles.length === 0) return null
  const cards = roles.map((role) => {
    const people = peopleOf(role.byUserType, userTypeId)
    const moved = has(role.id, userTypeId)
    return {
      key: role.id,
      name: role.name,
      on: holdable(role, userTypeId) !== moved,
      moved,
      many: people,
      why: people > 0 ? m.typeRoles_people({ count: people, name: role.name }) : undefined,
    }
  })
  return (
    <FolioPart
      ruled
      name={m.typeRoles_title()}
      note={m.typeRoles_count({ count: cards.filter(({ on }) => on).length })}
      data-testid="type-roles"
    >
      {!read.data.capabilities.canManage && cards.every(({ on }) => !on) ? (
        m.typeRoles_none()
      ) : (
        <TickCards
          label={m.typeRoles_title()}
          cards={cards}
          onTurn={
            read.data.capabilities.canManage
              ? (roleId) => {
                  const role = roles.find((one) => one.id === roleId)!
                  const card = cards.find((one) => one.key === roleId)!
                  if (card.on && !card.moved && card.many > 0) setHeld(role)
                  else turn(roleId, userTypeId)
                }
              : undefined
          }
        />
      )}
      <ConfirmDialog
        open={held !== null}
        title={m.rules_heldTitle({ name })}
        description={
          held === null
            ? ''
            : m.typeRoles_heldSays({
                name,
                role: held.name,
                count: peopleOf(held.byUserType, userTypeId),
              })
        }
        confirmLabel={m.rules_seePeople()}
        cancelLabel={commonMessages.action_cancel()}
        onCancel={() => setHeld(null)}
        onConfirm={() => {
          if (held === null) return
          setHeld(null)
          go('rbac/roles', { search: { role: held.id, tab: 'people' } })
        }}
      />
    </FolioPart>
  )
}
