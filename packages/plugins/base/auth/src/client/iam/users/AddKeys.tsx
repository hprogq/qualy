import { useState } from 'react'
import { PlusIcon } from 'lucide-react'
import { AtWidth } from '@qualy/ui/at-width'
import { FolioKey } from '@qualy/ui/folio'
import { usersPageActions, type UsersPageActionsContext } from '@qualy/ui-contract'
import { UiSlot } from '@qualy/web-runtime'
import { factsOf } from '@qualy/web-table/column'
import type { PeopleFrame } from './frame.ts'
import { NewUser } from './NewUser.tsx'
import type { Directory } from './use-directory.ts'
import * as m from '#messages'

/**
 * What adds people to a list: one more, and whatever other plugins offer. In the hand
 * those are offered on their own lists, which are among the contents there.
 */
export function AddKeys({
  directory: { list, refresh },
  frame,
  unitId,
}: {
  directory: Directory
  frame: PeopleFrame
  /** where the next one is likely to stand */
  unitId: string | null
}) {
  const [making, setMaking] = useState(false)
  return (
    <>
      <AtWidth from={768}>
        <UiSlot
          token={usersPageActions}
          waitForFirstPaint
          context={
            {
              anchorNodeId: unitId,
              onChanged: () => void refresh(),
            } satisfies UsersPageActionsContext
          }
        />
      </AtWidth>
      <FolioKey
        data-testid="user-new"
        icon={PlusIcon}
        label={m.users_new()}
        onClick={() => setMaking(true)}
      />
      {making && (
        <NewUser
          frame={frame}
          unitId={unitId}
          usual={factsOf(list.data?.facts ?? [], 'type').values[0]?.key}
          onMade={refresh}
          onClose={() => setMaking(false)}
        />
      )}
    </>
  )
}
