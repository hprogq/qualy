import { afterAll, beforeAll, vi } from 'vitest'

/** the page a message is read on, for a test of what is said that needs none of it drawn */
export const speaks = (locale: 'zh-CN' | 'en-US') => {
  beforeAll(() => {
    vi.stubGlobal('document', { documentElement: { dataset: { locale } } })
  })
  afterAll(() => vi.unstubAllGlobals())
}
