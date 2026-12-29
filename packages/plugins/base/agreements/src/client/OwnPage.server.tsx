import { answersOf } from '@qualy/web-rsc/queries'
import type { SurfacePrefetch } from '@qualy/web-rsc/request'
import { ownRead } from './own.server.ts'

export { default } from './OwnPage.tsx'

export const prefetch: SurfacePrefetch = async () => {
  const { state, coming } = await answersOf([ownRead()])
  return { hydration: state, coming }
}
