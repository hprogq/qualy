import { answersOf } from '@qualy/web-rsc/queries'
import type { SurfacePrefetch } from '@qualy/web-rsc/request'
import { terminologyRead } from './terminology-read.server.ts'

export { default } from './TerminologyPage.tsx'

// every term with its words is the whole of the page, and there with it
export const prefetch: SurfacePrefetch = async () => {
  const { state, coming } = await answersOf([terminologyRead()])
  return { hydration: state, coming }
}
