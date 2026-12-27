import { DownloadIcon } from 'lucide-react'
import { Effect, Stream } from 'effect'
import { Button } from '@qualy/ui/button'
import { downloadFile, fileNameOf } from '@qualy/ui/download'
import { dayKeyOf } from '@qualy/ui/instant'
import { toast } from '@qualy/ui/toast'
import { useList } from '@qualy/web-i18n'
import { useApi, useApiMutation, useDocumentNow } from '@qualy/web-runtime'
import { useReaderZone } from '@qualy/web-runtime/when'
import { orgApi } from '../api.ts'
import { refusalWords } from '../refusal-words.ts'
import * as m from '#messages'

const SHEET = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/** the whole structure as a workbook, a row to each unit */
export function ExportStructure() {
  const api = useApi(orgApi)
  const listed = useList()
  const now = useDocumentNow()
  const zone = useReaderZone()
  const take = useApiMutation({
    mutationFn: () =>
      api.org.exportStructure({ payload: {} }).pipe(
        Effect.flatMap(Stream.runCollect),
        Effect.map((chunks) => new Blob([...chunks] as BlobPart[], { type: SHEET })),
      ),
    onSuccess: (content) => {
      downloadFile({
        filename: fileNameOf([m.navigation_organization(), dayKeyOf(now, zone)], '.xlsx'),
        content,
        type: SHEET,
      })
    },
    onError: (error) => {
      toast.error(refusalWords(error, listed))
    },
  })
  return (
    <Button
      variant="outline"
      data-testid="structure-export"
      disabled={take.isPending}
      onClick={() => take.mutate()}
    >
      <DownloadIcon aria-hidden />
      {m.export_key()}
    </Button>
  )
}
