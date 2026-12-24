import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { assessmentApi } from '../api.ts'
import { type Lane, overviewReads } from '../overview-reads.ts'

/**
 * The feed as it was read, and whether it has moved since.
 *
 * A row arriving under somebody's eyes would push what they are reading
 * down, so what is new is asked for quietly and offered, never dropped in.
 */
export const useActivityFeed = (batchId: string, lane: Lane, page: string, wake: number) => {
  const query = useApiQuery(assessmentApi)
  const queryClient = useQueryClient()
  const activity = useQuery({
    ...query.assessment.listMyActivity.queryOptions(
      overviewReads(batchId, { lane, page }).activity,
    ),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    meta: { lane, batchId },
    placeholderData: (previous, previousQuery) =>
      previousQuery?.meta?.['lane'] === lane && previousQuery.meta['batchId'] === batchId
        ? previous
        : undefined,
  })
  const [changed, setChanged] = useState(false)
  const [probeAgain, setProbeAgain] = useState(0)
  const woken = useRef(wake)
  woken.current = wake
  const baseline = useRef<{ scope: string; version: string } | null>(null)
  const scope = `${batchId}:${lane}`
  const scopeRef = useRef(scope)
  scopeRef.current = scope
  const probeKey = useMemo(
    () => ['assessment-activity-probe', batchId, lane] as const,
    [batchId, lane],
  )
  useEffect(() => {
    if (activity.isPlaceholderData || activity.data === undefined) return
    const version = activity.data.version
    if (typeof version !== 'string') return
    if (baseline.current?.scope !== scope) {
      baseline.current = { scope, version }
      setChanged(false)
    } else if (baseline.current.version !== version) setChanged(true)
  }, [scope, activity.data, activity.isPlaceholderData])

  useEffect(() => {
    if (wake === 0 || baseline.current?.scope !== scope) return
    let active = true
    const expected = baseline.current
    const options = query.assessment.listMyActivity.queryOptions({
      params: { batchId },
      query: { page: '1', limit: '1', ...(lane === 'all' ? {} : { perspective: lane }) },
    })
    void queryClient
      .fetchQuery({ ...options, queryKey: probeKey, staleTime: 0, gcTime: 0, retry: false })
      .then(
        (current) => {
          if (active && baseline.current === expected && current.version !== expected.version)
            setChanged(true)
        },
        () => {},
      )
    return () => {
      active = false
      void queryClient.cancelQueries({ queryKey: probeKey, exact: true })
    }
  }, [wake, probeAgain, scope, batchId, lane, query, queryClient, probeKey, activity.data?.version])

  const refresh = async () => {
    const startedAt = woken.current
    await queryClient.invalidateQueries({
      queryKey: query.assessment.listMyActivity.key({ params: { batchId }, query: {} }),
      refetchType: 'none',
    })
    const refreshed = await activity.refetch()
    if (
      scopeRef.current === scope &&
      refreshed.isSuccess &&
      refreshed.data !== undefined &&
      typeof refreshed.data.version === 'string'
    ) {
      baseline.current = { scope, version: refreshed.data.version }
      setChanged(false)
      if (woken.current !== startedAt) setProbeAgain((value) => value + 1)
    }
  }
  return { activity, changed, refresh }
}
