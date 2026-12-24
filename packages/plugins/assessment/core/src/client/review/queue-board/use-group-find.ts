import { keepPreviousData } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useQuery } from '@qualy/web-runtime/query'
import { type QueuePage, type QueueRequest, useReviewQueueQuery } from '../queue.ts'
import { INDEX_PAGE } from './use-queue-index.ts'

const FIND_DELAY = 250

/**
 * Finding somebody, or a question, among all the queue is made of.
 *
 * The page of the index on show is looked through as somebody types. Where
 * there is more than that page the server is asked as well, for all of them:
 * somebody on another page is not somebody with nothing waiting.
 */
export function useGroupFind(batchId: string, request: QueueRequest, data: QueuePage | undefined) {
  const [text, setText] = useState('')
  const needle = text.trim()
  const [asked, setAsked] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setAsked(needle), needle === '' ? 0 : FIND_DELAY)
    return () => clearTimeout(timer)
  }, [needle])
  // days are called by what the reader's language makes of them, and are few
  const beyond = request.view !== 'time' && (data?.groupTotal ?? 0) > INDEX_PAGE
  const { view, unitId, search, mark } = request
  const found = useQuery({
    ...useReviewQueueQuery(batchId, {
      ...(view === undefined ? {} : { view }),
      ...(unitId === undefined ? {} : { unitId }),
      ...(search === undefined ? {} : { search }),
      ...(mark === undefined ? {} : { mark }),
      layout: 'overview',
      page: '1',
      limit: '1',
      groupPage: '1',
      groupSearch: asked,
    }),
    enabled: beyond && asked !== '',
    placeholderData: keepPreviousData,
  })
  const everywhere = beyond && needle !== ''
  return {
    text,
    onText: setText,
    /** those of the whole queue that match, once they are known; null while a page is all there is */
    matches: everywhere && asked !== '' && found.data !== undefined ? found.data : null,
    /** the whole of it is still being looked through for what was typed */
    looking: everywhere && (asked !== needle || found.isFetching),
  }
}

export type GroupFind = ReturnType<typeof useGroupFind>
