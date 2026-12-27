import { frameAnswers } from '@qualy/web-rsc/queries'
import type { SurfacePrefetch } from '@qualy/web-rsc/request'
import { ownRolesRead } from './own-roles.server.ts'

export { default } from './RolesFigure.tsx'

export const prefetch: SurfacePrefetch = () => frameAnswers([ownRolesRead()])
