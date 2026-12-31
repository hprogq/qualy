import { useMemo, useState } from 'react'
import type { PreviewDesk, PreviewTab } from '../preview/use-preview.ts'
import type { SetupLeaf } from './parts.ts'

/** what somebody setting that page up wants to see tried */
const TAB_OF: Readonly<Record<SetupLeaf, PreviewTab>> = {
  basics: 'try',
  scoring: 'try',
  fields: 'try',
  review: 'route',
  basis: 'reading',
  versions: 'try',
}

/**
 * The sheet beside the pages a question is set up on.
 *
 * Each page keeps whether it lies there, and which part of it shows: the ways
 * through review are looked at with the people who would take them, and what
 * is scored is tried out. Whom it is looked at for goes along.
 */
export const useBeside = (
  desk: PreviewDesk,
  leaf: SetupLeaf,
  /** it is there by itself where there is room, without anybody asking for it */
  byItself: boolean,
): PreviewDesk => {
  const [opened, setOpened] = useState<Partial<Record<SetupLeaf, boolean>>>({})
  const [comes, setComes] = useState(false)
  const [shown, setShown] = useState<{ leaf: SetupLeaf; tab: PreviewTab } | null>(null)
  const { who, setWho, tries } = desk
  const open = opened[leaf] ?? (byItself ? undefined : false)
  const tab = shown?.leaf === leaf ? shown.tab : TAB_OF[leaf]
  return useMemo(
    () => ({
      open,
      setOpen: (next) => {
        setOpened((was) => ({ ...was, [leaf]: next }))
        setComes(next)
      },
      comes,
      came: () => setComes(false),
      tab,
      setTab: (next) => setShown({ leaf, tab: next }),
      who,
      setWho,
      tries,
    }),
    [open, comes, tab, leaf, who, setWho, tries],
  )
}
