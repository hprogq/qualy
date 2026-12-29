import { useRef, useState, useSyncExternalStore } from 'react'
import { matchQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from '@qualy/ui/toast'
import { formatPlatformFailure, isUseCaseApiFailure } from '@qualy/web-i18n'
import { useApi, useApiQuery, useRunApi } from '@qualy/web-runtime'
import { basisApi, type Content, type Doubt } from '../../api.ts'
import { refusalWords } from '../../words/refusal-words.ts'
import { contentRead } from '../reads.ts'
import { settle as settled } from './acts.ts'
import { textOf } from './state.ts'
import { createTextStore, type TextMoment, type TextStore } from './store.ts'
import * as m from '#messages'

// The text of a charter on the page of whoever keeps it: read once, written
// on there, and sent as it is when they say so. What could not be read for
// sure in a scan is settled at once, on the page and with the server.

const NOTHING: TextMoment = {
  text: { rows: [], dropped: [], arranged: false },
  unsaved: false,
  undoable: false,
  redoable: false,
}
const still = () => () => {}

export const useTextMoment = (store: TextStore | null): TextMoment =>
  useSyncExternalStore(
    store?.subscribe ?? still,
    store?.get ?? (() => NOTHING),
    store?.get ?? (() => NOTHING),
  )

const tagOf = (error: unknown): string => (error as { readonly _tag?: string } | null)?._tag ?? ''
type Refusal = Parameters<typeof refusalWords>[0]
const wordsOf = (error: unknown): string =>
  isUseCaseApiFailure(error) ? refusalWords(error as Refusal) : formatPlatformFailure(error)

export interface TextSaving {
  readonly busy: 'saving' | 'copying' | 'publishing' | null
  /** somebody else changed the charter since it was read, and what is on the page cannot go into it */
  readonly late: boolean
  readonly onLate: (late: boolean) => void
  readonly save: () => Promise<boolean>
  readonly copy: (input: {
    readonly orgNodeId: string
    readonly name: string
  }) => Promise<string | null>
  readonly publish: (label: string) => Promise<boolean>
  readonly settle: (doubt: Doubt, says: string) => Promise<boolean>
}

/** another edition began with what was saved on one */
export type OnBegun = (from: string, to: string) => void

export const useText = (charterId: string, content: Content, writes: boolean, onBegun: OnBegun) => {
  const { edition } = content
  const make = () =>
    createTextStore(textOf(content), { editionId: edition.id, revision: edition.revision })
  const [store, setStore] = useState(make)
  /** which reading of it the store has answered to; what is saved from the page leaves the store as it is */
  const heard = useRef({ editionId: edition.id, revision: edition.revision })
  const moment = useTextMoment(store)
  // changed elsewhere, or by something other than what is written on the page
  const { editionId, revision } = store.stand()
  const news = edition.id !== heard.current.editionId || edition.revision !== heard.current.revision
  const older = edition.id === editionId && edition.revision < revision
  if (news && !older) {
    heard.current = { editionId: edition.id, revision: edition.revision }
    // what somebody has written is theirs to keep or to throw away
    if ((edition.id !== editionId || edition.revision !== revision) && !moment.unsaved) {
      setStore(make())
    }
  }
  const saving = useTextSaving(charterId, writes ? store : null, onBegun)
  return {
    store,
    moment,
    saving,
    /** throws away what is on the page and nowhere else: it is what was read last, and what is read next */
    reload: () => setStore(make()),
  }
}

const useTextSaving = (
  charterId: string,
  store: TextStore | null,
  onBegun: OnBegun,
): TextSaving => {
  const { assessmentBasis } = useApi(basisApi)
  const run = useRunApi()
  const query = useApiQuery(basisApi).assessmentBasis
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState<TextSaving['busy']>(null)
  const [late, setLate] = useState(false)
  const params = { charterId }

  /** what is said of the charters is asked for anew; what stands on the pages of files never changes */
  const told = () =>
    queryClient.invalidateQueries({
      queryKey: query.key(),
      predicate: (one) => !matchQuery({ queryKey: query.getCharterPages.key() }, one),
    })

  const during = async <A>(what: TextSaving['busy'], does: () => Promise<A>) => {
    setBusy(what)
    try {
      return await does()
    } catch (error) {
      if (tagOf(error) === 'ASSESSMENT_CHARTER_CHANGED') setLate(true)
      else toast.error(wordsOf(error))
      return null
    } finally {
      setBusy(null)
      void told()
    }
  }
  const keep = async (own: TextStore) => {
    if (!own.get().unsaved) return
    const { body, of } = own.sent()
    const from = own.stand()
    const { ids, ...stand } = await run(
      assessmentBasis.saveCharterText({ params, payload: { ...from, ...body } }),
    )
    own.keep(of, ids, stand)
    if (stand.editionId === from.editionId) return
    // the page goes over to the edition that began with it, which is read before anybody looks for it
    onBegun(from.editionId, stand.editionId)
    await queryClient.prefetchQuery(
      query.getCharterContent.queryOptions(contentRead(charterId, stand.editionId)),
    )
  }

  return {
    busy,
    late,
    onLate: setLate,
    save: async () => {
      if (store === null) return false
      const done = await during('saving', () => keep(store).then(() => true))
      if (done === true) toast.success(m.sheet_saved())
      return done === true
    },
    copy: async ({ orgNodeId, name }) => {
      if (store === null) return null
      const { body } = store.sent()
      const made = await during('copying', () =>
        run(
          assessmentBasis.copyCharter({
            params,
            payload: {
              editionId: store.stand().editionId,
              title: name,
              orgNodeId,
              // what was changed here and not saved goes into the copy, and this one stays as it was
              text: store.get().unsaved ? body : null,
            },
          }),
        ),
      )
      return made?.charterId ?? null
    },
    publish: async (label) => {
      if (store === null) return false
      const done = await during('publishing', async () => {
        await keep(store)
        await run(assessmentBasis.publishCharter({ params, payload: { ...store.stand(), label } }))
        return true
      })
      return done === true
    },
    settle: async (doubt, says) => {
      if (store === null) return false
      const done = await during(null, async () => {
        const { revision, placed } = await run(
          assessmentBasis.settleCharterDoubts({
            params,
            payload: { doubtIds: [doubt.id], settled: says },
          }),
        )
        // what somebody has written there themselves is theirs to put right
        if (!placed) toast.info(m.proof_notPlaced())
        store.told((text) => settled(text, doubt, says), {
          editionId: store.stand().editionId,
          revision,
        })
        return true
      })
      return done === true
    },
  }
}
