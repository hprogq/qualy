'use client'
import { useState } from 'react'
import { UploadIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import type { UsersPageActionsContext } from '@qualy/ui-contract'
import { usePageQueryUpdate } from '@qualy/web-runtime'
import { RECORDS_VIEW } from '../views.ts'
import { ImportWindow } from './window/ImportWindow.tsx'
import * as m from '#messages'

/** brings people in from a file, over the list they are added to */
export default function ImportKey({
  context: { anchorNodeId, onChanged },
}: {
  context: UsersPageActionsContext
}) {
  const write = usePageQueryUpdate()
  // another opening begins with nothing chosen
  const [opening, setOpening] = useState(0)
  const [open, setOpen] = useState(false)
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
    </>
  )
}
