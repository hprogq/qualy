import type { MouseEvent, ReactNode } from 'react'
import { PageLink } from '@qualy/web-runtime'
import { BackToContents } from '../contents/BackToContents.tsx'
import { useCameFrom } from './use-came-from.ts'
import * as m from '#messages'

/**
 * The way back from a list of claims in the hand: to the page that led to it, as
 * that was left, or else to the contents it was opened from.
 */
export function BackFromClaims({
  batchId,
  onPress,
  ...key
}: {
  batchId: string
  /** takes the step back to the contents, where there is one */
  onPress?: (event: MouseEvent<HTMLElement>) => void
  readonly className: string
  readonly children: ReactNode
}) {
  const from = useCameFrom()
  return from === null ? (
    <BackToContents
      page="assessment/batch-claims"
      batchId={batchId}
      label={m.records_back()}
      {...(onPress === undefined ? {} : { onPress })}
      {...key}
    />
  ) : (
    <PageLink
      page={from.page}
      params={{ batchId }}
      search={from.search}
      aria-label={from.word}
      data-testid="way-back"
      {...key}
    />
  )
}
