import { useMutation } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { upload } from '@qualy/plugin-storage/client'
import { toast } from '@qualy/ui/toast'
import { formatPlatformFailure, getApiErrorCode } from '@qualy/web-i18n'
import {
  useApi,
  useApiMutation,
  useApiQuery,
  useHandlePlatformFailure,
  useRunApi,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { directoryApi } from '../api.ts'
import { importRefusalWords } from '../words.ts'
import {
  levelsBelow,
  NAME,
  NAME_WORDS,
  NUMBER,
  NUMBER_WORDS,
  type Options,
  readColumns,
  type Uploaded,
} from './model.ts'
import * as m from '#messages'

/**
 * Everything that is chosen for one import, and what it comes to. The columns
 * are read off the headings of the file, and stand until somebody says another;
 * once all that is needed is known the file is checked by itself, again after
 * every change.
 */
export const useImport = ({
  options,
  unitId: here,
  onDone,
}: {
  options: Options
  /** the unit the list is of, where they most likely stand under */
  unitId: string | null
  onDone: (importId: string) => void
}) => {
  const api = useApi(directoryApi)
  const run = useRunApi()
  const query = useApiQuery(directoryApi)
  const handlePlatformFailure = useHandlePlatformFailure()
  const number = useTerm(authTerms.businessNumber)
  const [uploaded, setUploaded] = useState<Uploaded | null>(null)
  const [sheet, setSheet] = useState('')
  const [headerRow, setHeaderRow] = useState('1')
  const [userTypeId, setUserTypeId] = useState('')
  const known = (id: string | null) => options.units.some((unit) => unit.id === id)
  const [unitId, setUnitId] = useState<string | null>(
    known(here) ? here : (options.units[0]?.id ?? null),
  )
  /** it is brought in, and the file is not read again */
  const [made, setMade] = useState(false)
  /** the columns somebody said themselves, empty for one that is not used */
  const [said, setSaid] = useState<ReadonlyMap<string, string>>(new Map())

  const rowKnown = /^[1-9]\d{0,3}$/.test(headerRow.trim())
  const workbook = useQuery({
    ...query.directory.inspectUserImportUpload.queryOptions({
      params: { attachmentId: uploaded?.attachmentId ?? '' },
      query: {
        ...(sheet === '' ? {} : { sheet }),
        headerRow: rowKnown ? headerRow.trim() : '1',
      },
    }),
    enabled: uploaded !== null && rowKnown && !made,
    retry: false,
    placeholderData: (before) => (uploaded === null ? undefined : before),
  })
  const table = uploaded === null ? undefined : workbook.data?.table
  const unit = options.units.find(({ id }) => id === unitId)
  const levels = useMemo(
    () => levelsBelow(options, unit?.orgTypeId ?? options.root?.orgTypeId),
    [options, unit],
  )
  const read = useMemo(
    () =>
      readColumns(table?.headers ?? [], [
        { key: NAME, words: NAME_WORDS },
        { key: NUMBER, words: [number, ...NUMBER_WORDS] },
        ...levels.map(({ id, name }) => ({ key: id, words: [name] })),
      ]),
    [table, levels, number],
  )
  const headed = new Set((table?.headers ?? []).map(({ column }) => column))
  /** the column that says this, or nothing */
  const columnOf = (key: string): string => {
    const own = said.get(key)
    if (own === '') return ''
    return own !== undefined && headed.has(own) ? own : (read.get(key) ?? '')
  }
  const chosenLevels = levels.flatMap(({ id }) => {
    const column = columnOf(id)
    return column === '' ? [] : [{ orgTypeId: id, column }]
  })
  const ready =
    table !== undefined &&
    columnOf(NAME) !== '' &&
    columnOf(NUMBER) !== '' &&
    userTypeId !== '' &&
    unitId !== null
  const request = {
    attachmentId: uploaded?.attachmentId ?? '',
    sheet: table?.sheet ?? '',
    headerRow: Number(headerRow),
    userTypeId,
    mapping: {
      displayName: { column: columnOf(NAME) },
      businessNo: { column: columnOf(NUMBER) },
      organization: { anchorNodeId: unitId, levels: chosenLevels },
    },
  }
  const check = useQuery({
    ...query.directory.previewUserImport.queryOptions({ payload: request }),
    enabled: ready && !made,
    retry: false,
    staleTime: 0,
    placeholderData: (before) => (ready ? before : undefined),
  })

  const uploading = useMutation({
    mutationFn: async (file: File): Promise<Uploaded> => {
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
      return { attachmentId: meta.id, filename: meta.filename }
    },
    onSuccess: (file) => {
      // another file has columns of its own
      setSheet('')
      setHeaderRow('1')
      setSaid(new Map())
      setUploaded(file)
    },
    onError: (error) => {
      switch (getApiErrorCode(error)) {
        case 'USER_IMPORT_INVALID':
          return void toast.error(m.issue_fileTooLarge())
        case 'USER_IMPORT_SOURCE_UNAVAILABLE':
          return void toast.error(m.error_sourceUnavailable())
        default:
          if (!handlePlatformFailure(error)) toast.error(formatPlatformFailure(error))
      }
    },
  })
  const committing = useApiMutation({
    mutationFn: () =>
      api.directory.commitUserImport({
        payload: { ...request, expectedPlanFingerprint: check.data?.planFingerprint ?? '' },
      }),
    onSuccess: ({ importId, createdUsers, createdNodes }) => {
      setMade(true)
      toast.success(m.win_done({ users: createdUsers, units: createdNodes }))
      onDone(importId)
    },
    onError: (error) => {
      toast.error(importRefusalWords(error))
      // something changed since it was checked, and is told by checking again
      void check.refetch()
    },
  })
  return {
    options,
    uploaded,
    upload: uploading.mutate,
    uploading: uploading.isPending,
    /** back to choosing a file */
    drop: () => setUploaded(null),
    workbook,
    table,
    sheets: workbook.data?.sheets ?? [],
    sheet: table?.sheet ?? sheet,
    setSheet: (next: string) => {
      setSheet(next)
      setSaid(new Map())
    },
    headerRow,
    setHeaderRow: (next: string) => {
      setHeaderRow(next)
      setSaid(new Map())
    },
    userTypeId,
    setUserTypeId,
    unitId,
    setUnitId,
    unit,
    levels,
    columnOf,
    setColumn: (key: string, column: string) => setSaid(new Map(said).set(key, column)),
    ready,
    check,
    commit: () => committing.mutate(),
    committing: committing.isPending,
  }
}
export type Errand = ReturnType<typeof useImport>
