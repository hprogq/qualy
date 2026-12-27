'use client'
import { lazy, Suspense, useEffect, useState } from 'react'
import { UploadIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import type { UsersPageActionsContext } from '@qualy/ui-contract'
import { usePageQueryUpdate } from '@qualy/web-runtime'
import { RECORDS_VIEW } from '../views.ts'
import * as m from '#messages'

const load = () => import('./window/ImportWindow.tsx')
const ImportWindow = lazy(() => load().then((one) => ({ default: one.ImportWindow })))

/** how long the page stands before what the key opens is fetched */
const SETTLED_MS = 800

/**
 * Brings people in from a file, over the list they are added to. The key comes in
 * the first html of the page, among the others there; the window it opens does not.
 */
export default function ImportKey({
  context: { anchorNodeId, onChanged },
}: {
  context: UsersPageActionsContext
}) {
  const write = usePageQueryUpdate()
  // another opening begins with nothing chosen
  const [opening, setOpening] = useState(0)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const later = setTimeout(() => void load().catch(() => {}), SETTLED_MS)
    return () => clearTimeout(later)
  }, [])
  return (
    <>
      <Button
        variant="outline"
        data-testid="users-import"
        onClick={() => {
          setOpening(opening + 1)
          setOpen(true)
        }}
      >
        <UploadIcon aria-hidden />
        {m.win_act()}
      </Button>
      <Suspense fallback={null}>
        {opening > 0 && (
          <ImportWindow
            key={opening}
            open={open}
            unitId={anchorNodeId}
            onDone={(importId) => {
              setOpen(false)
              onChanged()
              // what it came to is read in its record
              write({ view: RECORDS_VIEW, import: importId, person: '' }, { history: 'push' })
            }}
            onClose={() => setOpen(false)}
          />
        )}
      </Suspense>
    </>
  )
}
