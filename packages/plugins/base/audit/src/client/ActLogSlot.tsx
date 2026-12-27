'use client'
import type { ActLogContext } from '@qualy/ui-contract'
import { ActLog } from './ActLog.tsx'

/** the record of a page's own things, for whichever page asks for it */
export default function ActLogSlot({ context }: { context: ActLogContext }) {
  return <ActLog {...context} />
}
