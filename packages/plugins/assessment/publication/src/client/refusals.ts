import { selectKey } from '@qualy/i18n-contract'
import { assertNever, formatPlatformFailure } from '@qualy/web-i18n'
import * as m from '#messages'
import type { RefusalReason } from '../errors.ts'

// Why something asked of a publication was not done, for the reader.

/** every failure an act on a publication can meet */
type Failure =
  | { readonly _tag: 'ASSESSMENT_BATCH_NOT_FOUND' }
  | { readonly _tag: 'ASSESSMENT_PUBLICATION_NOT_FOUND' }
  | { readonly _tag: 'ASSESSMENT_PUBLICATION_CHANGED' }
  | { readonly _tag: 'ASSESSMENT_PUBLICATION_REFUSED'; readonly reason: RefusalReason }
  | { readonly _tag: 'ASSESSMENT_PUBLICATION_UNSCORED'; readonly total: number }
  | {
      readonly _tag: 'ASSESSMENT_MOMENT_REFUSED'
      readonly reason: 'round-not-begun' | 'before-round-began' | 'in-the-future'
    }
  | { readonly _tag: 'ASSESSMENT_SCORING_UNAVAILABLE' }
  | { readonly _tag: 'ACCESS_DENIED' }
  | { readonly _tag: 'BAD_REQUEST' }

export const sayFailure = (failure: Failure): string => {
  switch (failure._tag) {
    case 'ASSESSMENT_BATCH_NOT_FOUND':
    case 'ASSESSMENT_PUBLICATION_NOT_FOUND':
      return m.error_notFound()
    case 'ASSESSMENT_PUBLICATION_CHANGED':
      return m.error_changed()
    case 'ASSESSMENT_PUBLICATION_REFUSED':
      return m.error_refused({ reason: selectKey(failure.reason) })
    case 'ASSESSMENT_PUBLICATION_UNSCORED':
      return m.error_unscored({ total: failure.total })
    case 'ASSESSMENT_MOMENT_REFUSED':
      return m.error_moment({ reason: selectKey(failure.reason) })
    case 'ASSESSMENT_SCORING_UNAVAILABLE':
      return m.error_scoring()
    case 'ACCESS_DENIED':
      return m.error_denied()
    case 'BAD_REQUEST':
      return formatPlatformFailure(failure)
    default:
      return assertNever(failure)
  }
}
