import { Pager } from '@qualy/ui/pager'
import { CardFoot } from '@qualy/ui/screen'
import * as m from '#messages'
import { scrollMotion, useBeside } from '../pointer.ts'

/** the strip under a list longer than a page; nothing under one that fits */
export function PagerFoot({
  list,
  size,
  onPage,
  anchor = 'queue-group',
  compact,
  disabled,
  testId = 'review-queue-pager',
}: {
  testId?: string
  disabled?: boolean
  list: {
    readonly page: number
    readonly from: number
    readonly to: number
    readonly total: number
  }
  size: number
  onPage: (page: number) => void
  /** the card whose top the next page is read from */
  anchor?: string
  /** figures alone, for a strip with little room; the window decides where the caller does not */
  compact?: boolean
}) {
  const beside = useBeside()
  if (list.total <= size) return null
  return (
    <CardFoot>
      <Pager
        testId={testId}
        disabled={disabled}
        label={m.review_pager()}
        page={list.page}
        pageSize={size}
        total={list.total}
        compact={compact ?? !beside}
        summary={m.review_pageSummary({
          from: list.from,
          to: list.to,
          total: list.total,
        })}
        onPage={(next) => {
          const anchorNode = document.querySelector<HTMLElement>(`[data-testid="${anchor}"]`)
          anchorNode?.focus({ preventScroll: true })
          anchorNode?.scrollIntoView({ block: 'nearest', behavior: scrollMotion() })
          onPage(next)
        }}
      />
    </CardFoot>
  )
}
