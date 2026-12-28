'use client'
import type { NavigationBadgeContext } from '@qualy/ui-contract'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useTermCount, useTerminology } from './terms.ts'

/** how many words there are to be chosen, beside the page of them */
export default function TermsFigure({ context }: { context: NavigationBadgeContext }) {
  return context.navigationId === 'settings/terminology/nav' ? <Many /> : null
}

function Many() {
  // every page knows how many; what they are is read with it, and is there when the
  // page of them is opened from here
  useTerminology()
  const count = useTermCount()
  return count === 0 ? null : commonMessages.figure_many({ count })
}
