import { useManifest } from '@qualy/web-runtime'

/** whether this reader may read the trail: the page of it is among theirs */
export const useTrailReadable = (): boolean =>
  useManifest().pages.some(({ id }) => id === 'audit/events')
