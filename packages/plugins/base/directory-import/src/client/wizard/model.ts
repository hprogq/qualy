import type { ApiResult } from '@qualy/web-runtime/api'
import { directoryApi } from '../api.ts'

// One import while it is being put together.

export type Preview = ApiResult<typeof directoryApi, 'directory', 'previewUserImport'>
export type Done = ApiResult<typeof directoryApi, 'directory', 'commitUserImport'>

export interface Uploaded {
  readonly attachmentId: string
  readonly filename: string
  readonly size: number
}

export interface LevelDraft {
  readonly key: number
  readonly orgTypeId: string
  readonly column: string
}

/** a size as a reader reads one, which is never in bytes past a kilobyte */
export const sizeText = (bytes: number): string =>
  bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`

/** what the server made of the mapping, as one line of the check's summary */
export function chainText(preview: Preview): string {
  return preview.chain
    .map((level) => (level.source === 'column' ? level.orgTypeName : level.detail))
    .join(' / ')
}
