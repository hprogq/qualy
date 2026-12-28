'use client'
import type { NavigationBadgeContext } from '@qualy/ui-contract'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useTermCount } from './terms.ts'

/** how many words there are to be chosen, beside the page of them; every page knows those */
export default function TermsFigure({ context }: { context: NavigationBadgeContext }) {
  const count = useTermCount()
  return context.navigationId === 'settings/terminology/nav' && count > 0
    ? commonMessages.figure_many({ count })
    : null
}
