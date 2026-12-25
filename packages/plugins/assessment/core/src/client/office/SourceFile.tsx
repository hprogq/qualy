import * as stylex from '@stylexjs/stylex'
import { formatPlatformFailure as formatError } from '@qualy/web-i18n'
import { useApi, useApiMutation, useApiQuery, useManifest } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { Button } from '@qualy/ui/button'
import { toast } from '@qualy/ui/toast'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ImportSourceFiles } from '../../attachment/contexts.ts'
import { assessmentApi } from '../api.ts'
import { sizeLabel } from '../entry/model.ts'
import * as m from '#messages'

const styles = stylex.create({
  line: { display: 'inline-flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 10 },
  size: { fontSize: 13, color: tokens.mutedForeground },
})

const useSource = (importId: string) => {
  const query = useApiQuery(assessmentApi)
  return useQuery({
    ...query.assessment.describeAdministrativeImportSource.queryOptions({ params: { importId } }),
    retry: false,
  }).data
}

/** the workbook a list was brought in from: what it is called and what it weighs */
export function SourceFile({ importId, filename }: { importId: string; filename: string }) {
  const source = useSource(importId)
  return (
    <span {...stylex.props(styles.line)}>
      {source?.filename ?? filename}
      {source !== undefined && (
        <span {...stylex.props(styles.size)}>{sizeLabel(Number(source.size))}</span>
      )}
    </span>
  )
}

/** hands the workbook back as it was handed over */
export function TakeSource({ importId }: { importId: string }) {
  const api = useApi(assessmentApi)
  const identity = useManifest().identity
  const source = useSource(importId)
  const take = useApiMutation({
    // asked again as it is taken: what stands on the page may have been read long ago
    mutationFn: () => api.assessment.describeAdministrativeImportSource({ params: { importId } }),
    onSuccess: ({ id }) => {
      if (identity !== undefined)
        window.location.assign(ImportSourceFiles.at({ importId }).contentUrl(id, identity))
    },
    onError: (error) =>
      toast.error(
        error._tag === 'ASSESSMENT_ATTACHMENT_NOT_FOUND'
          ? m.error_attachmentNotFound()
          : error._tag === 'ASSESSMENT_ADMINISTRATIVE_IMPORT_NOT_FOUND'
            ? m.error_administrativeImportNotFound()
            : formatError(error),
      ),
  })
  // a file that is no longer kept is not offered
  if (source === undefined) return null
  return (
    <Button variant="outline" size="sm" disabled={take.isPending} onClick={() => take.mutate()}>
      {m.office_downloadSource()}
    </Button>
  )
}
