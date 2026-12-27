'use client'
import { FolioPage } from '@qualy/ui/folio'
import { ScreenFill, usePageTitle } from '@qualy/web-runtime'
import { ProfileSheet } from './ProfileSheet.tsx'
import * as m from '#messages'

export default function AccountProfilePage() {
  usePageTitle(m.account_profile())
  return (
    <>
      <ScreenFill from="tablet" />
      <FolioPage title={m.account_profile()} opened="">
        <ProfileSheet />
      </FolioPage>
    </>
  )
}
