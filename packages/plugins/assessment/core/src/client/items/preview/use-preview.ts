import { useMemo, useState } from 'react'
import type { KeptTrials } from './use-trial.ts'

export const PREVIEW_TABS = ['try', 'route', 'reading'] as const
export type PreviewTab = (typeof PREVIEW_TABS)[number]

/** somebody of the round, whom a question is looked at for */
export interface PreviewPerson {
  readonly id: string
  readonly name: string
  readonly unit: string
}

export interface PreviewDesk {
  /** as the reader has put it; as long as they have not, it is there where there is room for it */
  readonly open: boolean | undefined
  readonly setOpen: (open: boolean) => void
  readonly tab: PreviewTab
  readonly setTab: (tab: PreviewTab) => void
  /** whose reviewers are shown; the first of the roster until somebody is chosen */
  readonly who: PreviewPerson | null
  readonly setWho: (who: PreviewPerson) => void
  /** what was filled in to try each question, whether or not the sheet is there now */
  readonly tries: KeptTrials
}

/** the sheet beside a question, which goes with the reader from one question to the next */
export const usePreview = (): PreviewDesk => {
  const [open, setOpen] = useState<boolean | undefined>(undefined)
  const [tab, setTab] = useState<PreviewTab>('try')
  const [who, setWho] = useState<PreviewPerson | null>(null)
  const [tries] = useState<KeptTrials>(() => new Map())
  return useMemo(
    () => ({ open, setOpen, tab, setTab, who, setWho, tries }),
    [open, tab, who, tries],
  )
}
