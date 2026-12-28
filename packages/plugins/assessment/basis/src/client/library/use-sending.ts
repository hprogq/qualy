import { upload } from '@qualy/plugin-storage/client'
import { formatPlatformFailure, isUseCaseApiFailure } from '@qualy/web-i18n'
import { useApi, useRunApi } from '@qualy/web-runtime'
import { basisApi } from '../api.ts'
import { type LibraryRefusal, refusalWords } from '../words/refusal-words.ts'
import * as m from '#messages'

// A file on its way from the browser to where files are kept. What becomes of
// it there is for whoever sent it to say, by what it is known by.

export const useSending = () => {
  const { assessmentBasis } = useApi(basisApi)
  const run = useRunApi()
  return async (
    file: File,
    unitId: string,
    {
      onProgress,
      signal,
    }: {
      /** how much of it is there, from 0 to 1 */
      readonly onProgress: (done: number) => void
      readonly signal?: AbortSignal
    },
  ): Promise<string> => {
    const ticket = await run(
      assessmentBasis.prepareCharterUpload({
        payload: {
          orgNodeId: unitId,
          fileName: file.name.slice(-255),
          declaredMime: file.type || 'application/octet-stream',
          size: String(file.size),
        },
      }),
    )
    await upload({ ...ticket, expiresAt: Date.parse(ticket.expiresAt) }, file, {
      onProgress: ({ loaded, total }) => onProgress(total === 0 ? 0 : loaded / total),
      signal,
    })
    return ticket.reservationId
  }
}

/** what the library has against it, where nothing else went wrong */
const refusalOf = (error: unknown): LibraryRefusal | null =>
  isUseCaseApiFailure(error) ? (error as LibraryRefusal) : null

/** why it did not arrive, in words */
export const sendingWords = (error: unknown): string => {
  const refusal = refusalOf(error)
  if (refusal !== null) return refusalWords(refusal)
  return error instanceof Error && !('_tag' in error)
    ? m.upload_failed()
    : formatPlatformFailure(error)
}

/** the file or its way was at fault, so that another try may do; and not what it was to become */
export const mayTryAgain = (error: unknown): boolean => {
  const refusal = refusalOf(error)
  return refusal === null || refusal._tag === 'ASSESSMENT_CHARTER_UPLOAD_REFUSED'
}
