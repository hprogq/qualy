'use client'
import type { NavigationBadgeContext } from '@qualy/ui-contract'
import { HandDue } from '@qualy/ui/folio'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { authApi } from '../api.ts'
import { inService } from './methods/doors.ts'
import { shutIn } from './types/type-rules.ts'
import { everybodyRead } from './users/reads.ts'
import * as m from '#messages'

/** how many people there are, of how many kinds and by how many ways, beside the pages of each */
export default function FrontFigures({ context }: { context: NavigationBadgeContext }) {
  switch (context.navigationId) {
    case 'auth/users/nav':
      return <People />
    case 'auth/user-types/nav':
      return <Kinds />
    case 'auth/login-methods/nav':
      return <Ways />
    default:
      return null
  }
}

function People() {
  const { data } = useQuery(useApiQuery(authApi).identity.listPeople.queryOptions(everybodyRead))
  return data === undefined ? null : m.figure({ count: data.total })
}

function Kinds() {
  const { data } = useQuery(useApiQuery(authApi).identity.getUserTypeRules.queryOptions())
  if (data === undefined) return null
  // whoever cannot sign in waits for the ways of their kind to be put right there
  const shut = shutIn(data.userTypes).reduce((sum, { states }) => sum + states.shut, 0)
  return shut > 0 ? (
    <HandDue>{m.types_shutFigure({ count: shut })}</HandDue>
  ) : (
    m.figure({ count: data.userTypes.length })
  )
}

function Ways() {
  const { data } = useQuery(useApiQuery(authApi).identity.listAuthProviders.queryOptions())
  return data === undefined ? null : m.figure({ count: data.providers.filter(inService).length })
}
