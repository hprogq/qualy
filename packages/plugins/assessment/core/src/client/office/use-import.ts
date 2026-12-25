import { useEffect, useMemo, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import {
  assertNever,
  formatPlatformFailure as formatError,
  isUseCaseApiFailure,
} from '@qualy/web-i18n'
import {
  useApi,
  useApiMutation,
  useApiQuery,
  useHandlePlatformFailure,
  useRunApi,
} from '@qualy/web-runtime'
import type { ApiError, ApiResult } from '@qualy/web-runtime/api'
import { useQuery } from '@qualy/web-runtime/query'
import { toast } from '@qualy/ui/toast'
import { assessmentApi } from '../api.ts'
import type { ItemDto } from '../entry/model.ts'
import { sayEntryFailure } from '../entry/refusals.ts'
import { type UploadedFile, uploadFile } from '../entry/upload.ts'
import type { ImportIssue } from './import-issues.ts'
import * as m from '#messages'

export type PreviewDto = ApiResult<
  typeof assessmentApi,
  'assessment',
  'previewAdministrativeImport'
>
export type PreviewRow = PreviewDto['rows'][number]
export type ColumnsDto = ApiResult<
  typeof assessmentApi,
  'assessment',
  'describeAdministrativeImportColumns'
>
export type ImportColumn = ColumnsDto['columns'][number]

type Failure =
  | ApiError<typeof assessmentApi, 'assessment', 'previewAdministrativeImport'>
  | ApiError<typeof assessmentApi, 'assessment', 'commitAdministrativeImport'>

/** how long the reason has to rest before the rows without one are held against it */
const SETTLE_MS = 600

const useRested = (value: string): string => {
  const [rested, setRested] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setRested(value), SETTLE_MS)
    return () => clearTimeout(timer)
  }, [value])
  return rested
}

const sayFailure = (error: Failure): string => {
  if (!isUseCaseApiFailure(error)) return formatError(error)
  switch (error._tag) {
    case 'ASSESSMENT_ADMINISTRATIVE_IMPORT_BUSY':
      return m.error_administrativeImportBusy()
    case 'ASSESSMENT_ADMINISTRATIVE_IMPORT_INVALID':
      return m.error_administrativeImportInvalid()
    case 'ASSESSMENT_BATCH_NOT_FOUND':
      return m.error_batchNotFound()
    case 'ASSESSMENT_BATCH_READ_ONLY':
      return m.error_batchReadOnly()
    case 'ASSESSMENT_ITEM_NOT_FOUND':
      return m.error_itemNotFound()
    case 'ASSESSMENT_ITEM_REVISION_CONFLICT':
      return m.error_itemRevisionConflict()
    case 'ASSESSMENT_SCORING_UNAVAILABLE':
      return m.error_scoringUnavailable()
    case 'ASSESSMENT_ATTACHMENT_NOT_FOUND':
      return m.error_attachmentNotFound()
    case 'ASSESSMENT_DETERMINATION_REFUSED':
      return m.error_determinationRefused({ reason: error.reason })
    case 'ASSESSMENT_ENTRY_ACTION_REFUSED':
      return sayEntryFailure(error, { formatError })
    default:
      return assertNever(error)
  }
}

/** why the file as a whole cannot be read as a list of this question */
export interface FileRefusal {
  readonly issues: readonly ImportIssue[]
  readonly says: string | null
}

const isBad = ({ issues }: PreviewRow) => issues.some(({ severity }) => severity === 'error')

/**
 * Bringing records in from a workbook: the file, what the server makes of
 * every row of it, and taking all of it in. The server reads the stored file
 * itself each time, and what it finds is worked out and thrown away until the
 * one press that writes anything.
 */
export const useImport = ({
  batchId,
  item,
  onDone,
}: {
  batchId: string
  item: ItemDto
  onDone: () => void
}) => {
  const api = useApi(assessmentApi)
  const run = useRunApi()
  const query = useApiQuery(assessmentApi)
  const handlePlatformFailure = useHandlePlatformFailure()
  const itemId = item.id
  const revisionId = item.currentRevision?.id ?? ''
  const columns = useQuery({
    ...query.assessment.describeAdministrativeImportColumns.queryOptions({ params: { itemId } }),
    staleTime: 60_000,
  })
  const [file, setFile] = useState<UploadedFile | null>(null)
  const [basis, setBasis] = useState('')
  const [checked, setChecked] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const rested = useRested(basis.trim())
  const upload = useMutation({
    mutationFn: (chosen: File) =>
      uploadFile(
        {
          prepare: ({ filename, declaredMime, size }) =>
            run(
              api.assessment.prepareAdministrativeImportUpload({
                params: { batchId },
                payload: { itemId, filename, declaredMime, size },
              }),
            ),
          complete: (reservationId) =>
            run(api.assessment.completeAdministrativeImportUpload({ params: { reservationId } })),
        },
        { batchId, itemId },
        chosen,
      ),
    onSuccess: (uploaded) => {
      setFile(uploaded)
      setChecked(false)
      setProblem(null)
    },
    onError: (error) => {
      if (!handlePlatformFailure(error)) toast.error(sayEntryFailure(error, { formatError }))
    },
  })
  const asked = {
    attachmentId: file?.attachmentId ?? '',
    itemId,
    expectedItemRevisionId: revisionId,
    ...(rested === '' ? {} : { defaultBasis: rested }),
  }
  const preview = useQuery({
    ...query.assessment.previewAdministrativeImport.queryOptions({
      params: { batchId },
      payload: asked,
    }),
    enabled: file !== null,
    staleTime: 60_000,
    retry: false,
    // the rows stay while only the reason for them is looked at again
    placeholderData: (before, last) =>
      (last?.queryKey.at(-1) as { payload?: { attachmentId?: string } } | undefined)?.payload
        ?.attachmentId === file?.attachmentId
        ? before
        : undefined,
  })
  const error = preview.isError ? (preview.error as Failure) : null
  const refusal: FileRefusal | null =
    error === null
      ? null
      : error._tag === 'ASSESSMENT_ADMINISTRATIVE_IMPORT_INVALID'
        ? { issues: error.issues, says: null }
        : { issues: [], says: sayFailure(error) }
  const answer = file === null || error !== null ? undefined : preview.data
  const told = useMemo(() => {
    const rows = answer?.rows ?? []
    const bad = rows.filter(isBad)
    const unsure = rows.filter((row) => row.issues.length > 0 && !isBad(row))
    return { rows, bad, unsure, fine: rows.length - bad.length - unsure.length }
  }, [answer])
  const commit = useApiMutation({
    mutationFn: () =>
      api.assessment.commitAdministrativeImport({
        params: { batchId },
        payload: { ...asked, confirmWarnings: checked },
      }),
    onSuccess: ({ importedCount }) => {
      toast.success(m.office_imported({ count: importedCount }))
      onDone()
    },
    onError: (failure) => {
      setProblem(sayFailure(failure))
      // whatever moved since the rows were looked at is in them now
      void preview.refetch()
    },
  })
  const working = file !== null && (preview.isFetching || rested !== basis.trim())
  const wants = ((): string | null => {
    if (columns.data?.refused != null) return m.office_importNeedsFiles()
    if (upload.isPending) return m.office_importSending()
    if (file === null) return m.office_wantsFile()
    if (refusal !== null) return m.office_wantsOther()
    if (answer === undefined || working) return m.office_importReading()
    if (told.bad.length > 0) return m.office_wantsRows({ count: told.bad.length })
    return told.unsure.length > 0 && !checked ? m.office_wantsChecked() : null
  })()
  return {
    columns,
    file,
    dropFile: () => {
      setFile(null)
      setChecked(false)
      setProblem(null)
    },
    send: (chosen: File) => upload.mutate(chosen),
    sending: upload.isPending,
    basis,
    setBasis,
    refusal,
    answer,
    told,
    working,
    checked,
    setChecked,
    wants,
    problem,
    busy: commit.isPending,
    commit: () => {
      setProblem(null)
      commit.mutate()
    },
  }
}

export type Importing = ReturnType<typeof useImport>
