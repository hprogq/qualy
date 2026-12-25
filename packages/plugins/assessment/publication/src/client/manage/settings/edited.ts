import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useApi, useApiMutation, useApiQuery, useLeaveGuard } from '@qualy/web-runtime'
import { toast } from '@qualy/ui/toast'
import { ordered } from '../../../audience.ts'
import {
  type PublicationAudience,
  publicationApi,
  type PublicationDetail,
  type PublicationTiming,
} from '../../api.ts'
import { sayFailure } from '../../refusals.ts'
import * as m from '#messages'

// The settings of a publication while somebody is at them: what is saved,
// with what they have changed over it. Kept above the tabs, so looking at the
// results in between loses nothing.

export interface Settings {
  readonly name: string
  readonly notes: string
  readonly timing: PublicationTiming
  readonly audience: PublicationAudience
}

export const settingsOf = ({
  name,
  notes,
  timing,
  audience,
}: Pick<PublicationDetail, keyof Settings>): Settings => ({ name, notes, timing, audience })

export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** opening the others, or telling places, takes what goes with it along */
export const wayTo = (
  audience: PublicationAudience,
  way: { readonly list: boolean; readonly ranks: boolean },
  usual: { readonly levels: readonly string[]; readonly saved: PublicationAudience },
): PublicationAudience => {
  const ranks = !way.ranks
    ? []
    : audience.ranks.length > 0
      ? audience.ranks
      : usual.saved.ranks.length > 0
        ? usual.saved.ranks
        : usual.levels
  const others = !way.list
    ? ('none' as const)
    : audience.others !== 'none'
      ? audience.others
      : usual.saved.others !== 'none'
        ? usual.saved.others
        : ('groups' as const)
  // a ranking is read in the order of its places, and a list without places never is
  return ordered({
    ...audience,
    ranks,
    others,
    ...(ranks.length > 0 && audience.ranks.length === 0 ? { order: 'rank' as const } : {}),
  })
}

export function useSettings(publication: PublicationDetail | undefined) {
  const api = useApi(publicationApi)
  const query = useApiQuery(publicationApi)
  const queryClient = useQueryClient()
  // only what was touched here: the rest is as it is saved, by whomever
  const [touched, setTouched] = useState<{ readonly of: string; readonly by: Partial<Settings> }>({
    of: '',
    by: {},
  })
  const mine = publication !== undefined && touched.of === publication.id ? touched.by : NOTHING
  const saved = useMemo(
    () => (publication === undefined ? null : settingsOf(publication)),
    [publication],
  )
  const settings = useMemo(() => (saved === null ? null : { ...saved, ...mine }), [saved, mine])
  const change =
    saved === null || settings === null
      ? {}
      : {
          ...(settings.name.trim() === saved.name ? {} : { name: settings.name.trim() }),
          ...(settings.notes === saved.notes ? {} : { notes: settings.notes }),
          ...(same(settings.timing, saved.timing) ? {} : { timing: settings.timing }),
          ...(same(settings.audience, saved.audience) ? {} : { audience: settings.audience }),
        }
  const unsaved = Object.keys(change).length > 0
  const { mutateAsync, isPending } = useApiMutation({
    mutationFn: () =>
      api.assessmentPublication.changePublication({
        params: { publicationId: publication!.id },
        payload: { revision: publication!.revision, ...change },
      }),
    onSuccess: () => {
      toast.success(m.set_saved())
      setTouched({ of: '', by: {} })
    },
    onError: (error) => toast.error(sayFailure(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: query.assessmentPublication.key() }),
  })
  const complete =
    settings !== null &&
    settings.name.trim() !== '' &&
    (settings.timing.kind === 'times' || settings.timing.stageId !== '')
  const save = async () => {
    try {
      await mutateAsync()
      return true
    } catch {
      // the reason has been said, where the reader is left to read it
      return false
    }
  }
  useLeaveGuard({ when: unsaved, ...(complete ? { onSave: save } : {}) })
  return {
    saved,
    settings,
    unsaved,
    complete,
    saving: isPending,
    save: () => void save(),
    put: (by: Partial<Settings>) => {
      if (publication !== undefined) setTouched({ of: publication.id, by: { ...mine, ...by } })
    },
    drop: () => setTouched({ of: '', by: {} }),
  }
}

const NOTHING: Partial<Settings> = {}

export type Editing = ReturnType<typeof useSettings>
