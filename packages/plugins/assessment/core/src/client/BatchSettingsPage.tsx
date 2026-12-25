'use client'
import { ScreenFill } from '@qualy/web-runtime'
import { BatchScreen } from './batch/BatchScreen.tsx'
import { SettingsFolio } from './settings/SettingsFolio.tsx'
import * as m from '#messages'

/** what the round is called and covers, what a reviewer picks from, and what becomes of it */
export default function BatchSettingsPage() {
  return (
    <>
      <ScreenFill from="tablet" />
      <BatchScreen title={m.settings_tab()} requires="manage" chrome="none" fill>
        {/* one page per round: what is typed for one is never laid over another */}
        {(batch) => <SettingsFolio key={batch.id} batch={batch} />}
      </BatchScreen>
    </>
  )
}
