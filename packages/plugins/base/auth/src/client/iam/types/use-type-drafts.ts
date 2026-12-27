import { useState } from 'react'
import { toast } from '@qualy/ui/toast'
import type { SheetDraft } from '@qualy/ui-contract'
import { useList } from '@qualy/web-i18n'
import { useApi, useApiMutation } from '@qualy/web-runtime'
import { useTurned } from '@qualy/web-table/use-turned'
import { authApi } from '../../api.ts'
import { typeRefusalWords } from './refusal-words.ts'
import {
  foundBy,
  type RuleChanges,
  signedInBy,
  standsAt,
  takes,
  type TypeRules,
  type UserType,
} from './type-rules.ts'
import * as m from '#messages'

/**
 * Where each kind of person may stand and how it may sign in, with the changes
 * that are not saved yet: made in the table of all of them or on the page of
 * one, they are the same changes, and one bar saves them together.
 */
export const useTypeDrafts = (rules: TypeRules, refresh: () => Promise<unknown>) => {
  const api = useApi(authApi)
  const listed = useList()
  const units = useTurned()
  const ways = useTurned()
  // kinds that were told to stand anywhere, or no longer anywhere
  const [open, setOpen] = useState<ReadonlyMap<string, boolean>>(new Map())
  const typeOf = (id: string) => rules.userTypes.find((type) => type.id === id)
  const wayOf = (id: string) => rules.ways.find((way) => way.id === id)
  const wasOpen = (type: UserType) => type.placementPolicy.mode === 'unrestricted'
  const isOpen = (type: UserType) =>
    open.get(type.id) ??
    (wasOpen(type) && !units.pairs.some(([userTypeId]) => userTypeId === type.id))

  const turned = units.pairs.map(([userTypeId, orgTypeId]) => ({ userTypeId, orgTypeId }))
  const doors = ways.pairs.map(([userTypeId, providerId]) => ({ userTypeId, providerId }))
  const stood = ({ userTypeId, orgTypeId }: (typeof turned)[number]) => {
    const type = typeOf(userTypeId)
    return type !== undefined && standsAt(type, orgTypeId)
  }
  const taken = ({ userTypeId, providerId }: (typeof doors)[number]) => {
    const way = wayOf(providerId)
    return way !== undefined && takes(way, userTypeId)
  }
  const changes: RuleChanges = {
    units: {
      allow: turned.filter((pair) => !stood(pair)),
      forbid: turned.filter(stood),
      everywhere: [...open].map(([userTypeId, on]) => ({ userTypeId, on })),
    },
    ways: { allow: doors.filter((pair) => !taken(pair)), forbid: doors.filter(taken) },
  }
  const count = units.count + ways.count + open.size

  /** what the changes come to for people: who can come in now, and who no longer can */
  const says = (): string[] => {
    const said = doors.flatMap((pair) => {
      const type = typeOf(pair.userTypeId)
      const way = wayOf(pair.providerId)
      if (type === undefined || way === undefined || type.userCount === 0) return []
      const words = { type: type.name, way: way.name }
      return taken(pair)
        ? [m.types_lose({ ...words, count: type.userCount })]
        : way.by === 'binding'
          ? [m.types_bind(words)]
          : [m.types_gain({ ...words, count: foundBy(way, type) })]
    })
    if (said.length > 1) {
      const kinds = new Set(doors.map((pair) => pair.userTypeId))
      const people = [...kinds].reduce((sum, id) => sum + (typeOf(id)?.userCount ?? 0), 0)
      return [m.types_affects({ count: people })]
    }
    if (said.length === 1) return said
    const { allow, forbid } = changes.units
    const words = [
      ...(allow.length > 0 ? [m.types_unitsAdded({ count: allow.length })] : []),
      ...(forbid.length > 0 ? [m.types_unitsRemoved({ count: forbid.length })] : []),
    ]
    return words.length === 0 ? [] : [listed(words)]
  }

  const drop = () => {
    units.drop()
    ways.drop()
    setOpen(new Map())
  }
  const change = useApiMutation({
    mutationFn: () => api.identity.changeUserTypeRules({ payload: changes }),
    onSuccess: drop,
    onError: (error) => {
      toast.error(typeRefusalWords(error))
    },
    onSettled: refresh,
  })
  const [words] = says()
  const draft: SheetDraft = {
    count,
    ...(words === undefined ? {} : { says: words }),
    save: () =>
      change.mutateAsync().then(
        () => true,
        () => false,
      ),
    drop,
  }
  return {
    draft,
    units,
    ways,
    isOpen,
    /** whether the rule holds as it would be saved */
    stands: (type: UserType, orgTypeId: string) =>
      isOpen(type) || standsAt(type, orgTypeId) !== units.has(type.id, orgTypeId),
    lets: (type: UserType, wayId: string) => {
      const way = wayOf(wayId)
      return way !== undefined && takes(way, type.id) !== ways.has(type.id, wayId)
    },
    turnUnit: (type: UserType, orgTypeId: string) => units.turn(type.id, orgTypeId),
    turnWay: (type: UserType, wayId: string) => ways.turn(type.id, wayId),
    /** any kind of unit, or only the ones it is said to stand at */
    turnOpen: (type: UserType) => {
      for (const [userTypeId, orgTypeId] of units.pairs) {
        if (userTypeId === type.id) units.turn(userTypeId, orgTypeId)
      }
      const now = !isOpen(type)
      setOpen((held) => {
        const next = new Map(held)
        if (now === wasOpen(type)) next.delete(type.id)
        else next.set(type.id, now)
        return next
      })
    },
    /** how many people are signed in now through a way the changes shut to them */
    signedOut: doors.filter(taken).reduce((sum, pair) => {
      const way = wayOf(pair.providerId)
      return sum + (way === undefined ? 0 : signedInBy(way, pair.userTypeId))
    }, 0),
  }
}

export type TypeDrafts = ReturnType<typeof useTypeDrafts>
