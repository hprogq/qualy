import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { SheetDraft } from '@qualy/ui-contract'
import { useLeaveGuard } from '../routing/leave-guard.tsx'

// The unsaved changes of a sheet, kept by its parts and saved by its one bar.

export type HoldDraft = (part: string, draft: SheetDraft | null) => void

/** the changes of a page: its own, and whatever its parts hold beside them */
export const useSheetDrafts = (own: SheetDraft | null) => {
  const [held, setHeld] = useState<ReadonlyMap<string, SheetDraft>>(new Map())
  const [saving, setSaving] = useState(false)
  const hold = useCallback<HoldDraft>((part, draft) => {
    setHeld((now) => {
      if (draft === null && !now.has(part)) return now
      const next = new Map(now)
      if (draft === null) next.delete(part)
      else next.set(part, draft)
      return next
    })
  }, [])
  const drafts = [own, ...held.values()].filter(
    (draft): draft is SheetDraft => draft !== null && draft.count > 0,
  )
  const count = drafts.reduce((sum, draft) => sum + draft.count, 0)
  /** one after another: what was refused stays, and so does whatever comes after it */
  const save = async () => {
    setSaving(true)
    try {
      for (const draft of drafts) if (!(await draft.save())) return false
      return true
    } finally {
      setSaving(false)
    }
  }
  useLeaveGuard({ when: count > 0, onSave: save })
  return {
    count,
    says: drafts.flatMap((draft) => (draft.says === undefined ? [] : [draft.says])),
    saving,
    save,
    drop: () => {
      for (const draft of drafts) draft.drop()
    },
    hold,
  }
}

/** hands a part's changes to the page it stands on, for as long as it stands there */
export const useHeldDraft = (hold: HoldDraft, part: string, draft: SheetDraft) => {
  const { count, says } = draft
  // the latest changes, read when they are saved rather than when they were handed over
  const latest = useRef(draft)
  useLayoutEffect(() => {
    latest.current = draft
  })
  useEffect(() => {
    hold(
      part,
      count === 0
        ? null
        : {
            count,
            ...(says === undefined ? {} : { says }),
            save: () => latest.current.save(),
            drop: () => latest.current.drop(),
          },
    )
  }, [hold, part, count, says])
  useEffect(() => () => hold(part, null), [hold, part])
}
