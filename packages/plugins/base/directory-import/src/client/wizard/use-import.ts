import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { upload } from '@qualy/plugin-storage/client'
import type { PickedOrgNode } from '@qualy/ui-contract'
import { toast } from '@qualy/ui/toast'
import {
  assertNever,
  formatPlatformFailure,
  getApiErrorCode,
  type UseCaseApiFailure,
} from '@qualy/web-i18n'
import {
  useApi,
  useApiMutation,
  useApiQuery,
  useHandlePlatformFailure,
  useRunApi,
} from '@qualy/web-runtime'
import type { ApiError } from '@qualy/web-runtime/api'
import { useQuery } from '@qualy/web-runtime/query'
import * as m from '#messages'
import { directoryApi } from '../api.ts'
import type { Done, LevelDraft, Preview, Uploaded } from './model.ts'

/** why a check or a commit was refused, in words */
const sayImportFailure = (
  error: UseCaseApiFailure<
    ApiError<typeof directoryApi, 'directory', 'previewUserImport' | 'commitUserImport'>
  >,
): string => {
  switch (error._tag) {
    case 'USER_IMPORT_BUSY':
      return m.error_busy()
    case 'USER_IMPORT_INVALID':
      return m.error_invalid()
    case 'USER_IMPORT_MAPPING_INVALID':
      return m.error_mappingInvalid()
    case 'USER_IMPORT_PLAN_CHANGED':
      return m.error_planChanged()
    case 'USER_IMPORT_SOURCE_UNAVAILABLE':
      return m.error_sourceUnavailable()
    case 'USER_IMPORT_SOURCE_USED':
      return m.error_sourceUsed()
    default:
      return assertNever(error)
  }
}

/** everything chosen for one import, and what the server said to it so far */
export const useImport = (anchorNodeId: string | null) => {
  const api = useApi(directoryApi)
  const query = useApiQuery(directoryApi)
  const queryClient = useQueryClient()
  const options = useQuery(query.directory.getUserImportOptions.queryOptions({}))

  const [at, setAt] = useState(0)
  const [uploaded, setUploaded] = useState<Uploaded | null>(null)
  const [sheet, setSheet] = useState('')
  const [headerRow, setHeaderRow] = useState('1')
  const [displayNameColumn, setDisplayNameColumn] = useState('')
  const [businessNoColumn, setBusinessNoColumn] = useState('')
  const [userTypeId, setUserTypeId] = useState('')
  const [anchor, setAnchor] = useState<string | null>(anchorNodeId)
  const [anchorNamed, setAnchorNamed] = useState<PickedOrgNode | null>(null)
  const [levels, setLevels] = useState<readonly LevelDraft[]>([])
  const [preview, setPreview] = useState<Preview | null>(null)
  const [done, setDone] = useState<Done | null>(null)

  const inspect = useQuery({
    ...query.directory.inspectUserImportUpload.queryOptions({
      params: { attachmentId: uploaded?.attachmentId ?? '' },
      query: {
        ...(sheet === '' ? {} : { sheet }),
        headerRow: headerRow.trim() === '' ? '1' : headerRow.trim(),
      },
    }),
    enabled: uploaded !== null && /^[1-9]\d{0,3}$/.test(headerRow.trim()),
    retry: false,
  })
  const table = inspect.data?.table
  const headers = useMemo(() => table?.headers ?? [], [table])

  const run = useRunApi()
  const handlePlatformFailure = useHandlePlatformFailure()
  const uploading = useMutation({
    mutationFn: async (file: File) => {
      const ticket = await run(
        api.directory.prepareUserImportUpload({
          payload: {
            filename: file.name,
            declaredMime: file.type || 'application/octet-stream',
            size: String(file.size),
          },
        }),
      )
      await upload(
        {
          reservationId: ticket.reservationId,
          attachmentId: ticket.attachmentId,
          grant: ticket.grant,
          expiresAt: Date.parse(ticket.expiresAt),
        },
        file,
        {},
      )
      const meta = await run(
        api.directory.completeUserImportUpload({
          params: { reservationId: ticket.reservationId },
        }),
      )
      return {
        attachmentId: meta.id,
        filename: meta.filename,
        size: file.size,
      } satisfies Uploaded
    },
    onSuccess: (file) => {
      setUploaded(file)
      setSheet('')
      setPreview(null)
      setAt(1)
    },
    onError: (error) => {
      switch (getApiErrorCode(error)) {
        case 'USER_IMPORT_INVALID':
          toast.error(m.error_invalid())
          return
        case 'USER_IMPORT_SOURCE_UNAVAILABLE':
          toast.error(m.error_sourceUnavailable())
          return
        default:
          if (!handlePlatformFailure(error)) toast.error(formatPlatformFailure(error))
      }
    },
  })

  const request = () => ({
    attachmentId: uploaded?.attachmentId ?? '',
    sheet: table?.sheet ?? sheet,
    headerRow: Number(headerRow),
    userTypeId,
    mapping: {
      displayName: { column: displayNameColumn },
      businessNo: { column: businessNoColumn },
      organization: {
        anchorNodeId: anchor,
        levels: levels.map((level) => ({ orgTypeId: level.orgTypeId, column: level.column })),
      },
    },
  })
  const checking = useApiMutation({
    mutationFn: () => api.directory.previewUserImport({ payload: request() }),
    onSuccess: (found) => {
      setPreview(found)
      setAt(3)
    },
    onError: (error) => toast.error(sayImportFailure(error)),
  })
  const committing = useApiMutation({
    mutationFn: () =>
      api.directory.commitUserImport({
        payload: { ...request(), expectedPlanFingerprint: preview?.planFingerprint ?? '' },
      }),
    onSuccess: (result) => {
      setDone(result)
      setAt(4)
      void queryClient.invalidateQueries({ queryKey: query.directory.listUserImports.key() })
    },
    onError: (error) => toast.error(sayImportFailure(error)),
  })

  const orgTypes = options.data?.orgTypes ?? []
  // Where everyone in this file will stand, assembled: the unit they all
  // hang under, then one level per column. It is the third step's whole
  // question, and nothing but this answers it before the check runs.
  const anchorLabel =
    anchor === null
      ? (options.data?.root?.name ?? m.mapping_anchorRoot())
      : anchorNamed !== null && anchorNamed.id === anchor
        ? anchorNamed.path
        : m.mapping_anchorChosen()
  const firstRow = table?.sample[0]
  const examplePath = [
    anchorLabel,
    ...levels.map((level) => firstRow?.cells[level.column] ?? ''),
  ].filter((part) => part !== '')
  const exampleName = firstRow?.cells[displayNameColumn] ?? ''

  return {
    at,
    goTo: setAt,
    /** back to the first step, with another file */
    restart: () => {
      setUploaded(null)
      setPreview(null)
      setDone(null)
      setAt(0)
    },
    uploaded,
    upload: uploading.mutate,
    uploading: uploading.isPending,
    inspect,
    table,
    headers,
    sheet: table?.sheet ?? sheet,
    setSheet,
    headerRow,
    setHeaderRow,
    displayNameColumn,
    setDisplayNameColumn,
    businessNoColumn,
    setBusinessNoColumn,
    userTypes: options.data?.userTypes ?? [],
    userTypeId,
    setUserTypeId,
    /** the kinds of unit a level may be: any but the root's */
    levelTypes: orgTypes.filter((type) => type.id !== options.data?.root?.orgTypeId),
    typeName: (id: string) => orgTypes.find((type) => type.id === id)?.name ?? '',
    anchor,
    anchorLabel,
    setAnchor: (id: string | null, named: PickedOrgNode | null) => {
      setAnchor(id)
      setAnchorNamed(named)
    },
    levels,
    addLevel: () =>
      setLevels((current) => [...current, { key: Date.now(), orgTypeId: '', column: '' }]),
    setLevel: (key: number, patch: Partial<LevelDraft>) =>
      setLevels((current) => current.map((one) => (one.key === key ? { ...one, ...patch } : one))),
    dropLevel: (key: number) => setLevels((current) => current.filter((one) => one.key !== key)),
    /** what the file's own first row comes to, which is the proof the path is right */
    exampleLine:
      examplePath.length === 0
        ? m.mapping_exampleUnready()
        : [examplePath.join(' / '), exampleName].filter((part) => part !== '').join(' - '),
    mappingReady:
      displayNameColumn !== '' &&
      businessNoColumn !== '' &&
      userTypeId !== '' &&
      levels.every((level) => level.orgTypeId !== '' && level.column !== ''),
    check: () => checking.mutate(),
    checking: checking.isPending,
    preview,
    commit: () => committing.mutate(),
    committing: committing.isPending,
    done,
  }
}

export type ImportErrand = ReturnType<typeof useImport>
