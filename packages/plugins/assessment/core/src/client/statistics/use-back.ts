import { useLocation } from 'react-router'

/** what a page led to from here is told, so that it can lead back to this one as it was left */
export const useBack = (): Readonly<Record<string, string>> => {
  const { search } = useLocation()
  const left = search.replace(/^\?/, '')
  return { from: 'statistics', ...(left === '' ? {} : { back: left }) }
}
