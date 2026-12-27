import type { MouseEvent, ReactNode } from 'react'
import type { NamespacedId } from '@qualy/ui-contract'
import { PageLink } from '@qualy/web-runtime'

/**
 * The way from something opened in the contents of a page back to them, at the
 * head of a phone. A link to where they stand, so that it leads there before
 * anything of the page has run and while its data is on the way.
 */
export function BackToContents({
  page,
  batchId,
  search,
  label,
  onPress,
  ...key
}: {
  page: NamespacedId
  batchId: string
  /** which face of the page the contents are, where it has several */
  search?: Readonly<Record<string, string>>
  /** where it leads, for a reader who sees an arrow and nothing else */
  label: string
  /** takes the step back instead, where there is one (`useStepInto`) */
  onPress?: (event: MouseEvent<HTMLElement>) => void
  readonly className: string
  readonly children: ReactNode
}) {
  return (
    <PageLink
      page={page}
      params={{ batchId }}
      {...(search === undefined ? {} : { search })}
      replace
      aria-label={label}
      data-testid="to-contents"
      {...(onPress === undefined ? {} : { onClick: onPress })}
      {...key}
    />
  )
}
