import { useState } from 'react'
import type { SheetDraft } from '@qualy/ui-contract'
import { toast } from '@qualy/ui/toast'
import { useApi, useApiMutation } from '@qualy/web-runtime'
import { useTurned } from '@qualy/web-table/use-turned'
import { authApi } from '../../api.ts'
import type { Door, DoorDetail, UserTypeRow } from './doors.ts'
import { type EntranceKind, fieldShown, formValues } from './form-values.ts'
import { doorRefusalWords } from './refusal-words.ts'
import * as m from '#messages'

/**
 * What one door is told, with the changes that are not saved yet: whom it
 * takes, what its kind has to know, and its name. One bar saves them, the
 * audience first, and each part that went through is no change any more.
 */
export const useDoorDraft = ({
  door,
  detail,
  kind,
  types,
  refresh,
}: {
  door: Door
  /** not known until it has been read, and nothing of it may be saved before */
  detail: DoorDetail | undefined
  kind: EntranceKind | undefined
  types: readonly UserTypeRow[]
  refresh: () => Promise<unknown>
}) => {
  const api = useApi(authApi)
  const [name, setName] = useState<string | null>(null)
  // only the boxes somebody typed in: an untouched box is not sent
  const [values, setValues] = useState<Record<string, string>>({})
  const turned = useTurned()
  const [opened, setOpened] = useState<boolean | null>(null)

  // ---- whom it takes ----
  const { audience } = door
  const wasOpen = audience.mode === 'unrestricted'
  const open = opened ?? (wasOpen && turned.count === 0)
  const tookIn = (id: string) =>
    audience.mode === 'unrestricted' || audience.userTypeIds.includes(id)
  const takes = (id: string) => open || tookIn(id) !== turned.has(door.id, id)
  const taken = types.filter((type) => takes(type.id)).map(({ id }) => id)
  const audienceChanges = turned.count + (opened === null ? 0 : 1)
  /** how many sessions the audience as it would be ends; unknown until the door has been read */
  const ending =
    audienceChanges === 0 || open
      ? 0
      : detail?.usage.sessionsByUserType
          .filter((row) => !taken.includes(row.userTypeId))
          .reduce((sum, row) => sum + row.sessions, 0)

  // ---- what its kind has to know ----
  const config = detail?.config ?? {}
  const secrets = detail?.secrets ?? []
  const fields = kind?.fields ?? []
  const holds = kind === undefined ? {} : formValues(kind, config, {})
  const willHold = kind === undefined ? {} : formValues(kind, config, values)
  const changedValues = Object.fromEntries(
    Object.entries(values).filter(([key, typed]) => {
      const field = fields.find((one) => one.key === key)
      if (field === undefined) return false
      return field.kind === 'secret' ? typed.trim() !== '' : willHold[key] !== holds[key]
    }),
  )
  const settingChanges = Object.keys(changedValues).length
  // a door in service keeps what it needs: a save that would leave a box it
  // shows empty - emptied, or newly shown by another box - is not offered
  const emptied =
    door.status !== 'active' || settingChanges === 0
      ? undefined
      : fields.find(
          (field) =>
            field.required &&
            fieldShown(field, willHold) &&
            (field.kind === 'secret'
              ? !(secrets.find((one) => one.key === field.key)?.stored ?? false) &&
                (values[field.key] ?? '').trim() === ''
              : willHold[field.key] === ''),
        )

  const words = name?.trim() ?? door.name
  const renamed = words !== '' && words !== door.name
  const count = audienceChanges + settingChanges + (renamed ? 1 : 0)

  const dropAudience = () => {
    turned.drop()
    setOpened(null)
  }
  const saveAudience = useApiMutation({
    mutationFn: (version: number) =>
      api.identity.setAuthProviderAudience({
        params: { providerId: door.id },
        payload: {
          version,
          audience: open ? { mode: 'unrestricted' } : { mode: 'allow-list', userTypeIds: taken },
        },
      }),
    onSuccess: dropAudience,
    onError: (error) => {
      toast.error(doorRefusalWords(error))
    },
  })
  const saveDetails = useApiMutation({
    mutationFn: (version: number) =>
      api.identity.updateAuthProvider({
        params: { providerId: door.id },
        payload: {
          version,
          ...(renamed ? { name: words } : {}),
          ...(settingChanges > 0 ? { values: changedValues } : {}),
        },
      }),
    onSuccess: () => {
      setName(null)
      setValues({})
    },
    onError: (error) => {
      toast.error(doorRefusalWords(error))
    },
  })
  const save = async () => {
    try {
      let { version } = door
      if (audienceChanges > 0) ({ version } = await saveAudience.mutateAsync(version))
      if (renamed || settingChanges > 0) await saveDetails.mutateAsync(version)
      return true
    } catch {
      return false
    } finally {
      await refresh()
    }
  }
  const says =
    emptied !== undefined
      ? m.doors_required({ field: emptied.label })
      : ending !== undefined && ending > 0
        ? m.doors_ending({ count: ending })
        : undefined
  const draft: SheetDraft = {
    count,
    ...(says === undefined ? {} : { says }),
    save,
    drop: () => {
      dropAudience()
      setName(null)
      setValues({})
    },
  }
  return {
    draft,
    /** what stands in the way of saving; a name cannot be nothing, nor a needed setting */
    blocked: emptied !== undefined || (name !== null && words === '') || ending === undefined,
    ending: ending ?? 0,
    name: name ?? door.name,
    setName,
    values,
    setValues,
    open,
    takes,
    moved: (id: string) => takes(id) !== tookIn(id),
    turn: (id: string) => turned.turn(door.id, id),
    turnOpen: () => {
      turned.drop()
      setOpened(!open === wasOpen ? null : !open)
    },
  }
}

export type DoorDraft = ReturnType<typeof useDoorDraft>
