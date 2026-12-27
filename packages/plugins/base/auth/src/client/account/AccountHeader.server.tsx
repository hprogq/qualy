import { frameAnswers } from '@qualy/web-rsc/queries'
import type { SurfacePrefetch } from '@qualy/web-rsc/request'
import { selfRead } from './own.server.ts'

export { default } from './AccountHeader.tsx'

export const prefetch: SurfacePrefetch = () => frameAnswers([selfRead()])
