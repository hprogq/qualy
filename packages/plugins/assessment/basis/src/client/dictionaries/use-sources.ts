import { Effect, Stream } from 'effect'
import { downloadFile, fileNameOf } from '@qualy/ui/download'
import { toast } from '@qualy/ui/toast'
import { useApi, useApiMutation, useManifest } from '@qualy/web-runtime'
import { DictionaryFiles } from '../../dictionaries/content.ts'
import { basisApi, type Dictionary, type DictionaryEdition } from '../api.ts'
import { refusedWords } from './sheet/use-saving.ts'

const SHEET = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/** a file of a dictionary that this person may have */
export type SourceFile = NonNullable<DictionaryEdition['files'][number]['file']> & {
  readonly name: string
}

/**
 * The files an edition goes by: those that were brought into it, or into the
 * one before it that had any. What somebody wrote since came out of none.
 */
export const sourcesOf = (
  { draft, editions }: Pick<Dictionary, 'draft' | 'editions'>,
  edition: DictionaryEdition | null,
): readonly SourceFile[] => {
  if (edition === null) return []
  const all = [...(draft === null ? [] : [draft]), ...editions]
    .filter(({ number }) => number <= edition.number)
    .toSorted((a, b) => b.number - a.number)
  const from = all.find(({ files }) => files.length > 0)
  return (from?.files ?? []).flatMap(({ name, file }) => (file === null ? [] : [{ ...file, name }]))
}

/** having the files of a dictionary, and the dictionary itself as one */
export const useSources = (dictionaryId: string) => {
  const { assessmentBasis } = useApi(basisApi)
  const identity = useManifest().identity
  const exporting = useApiMutation({
    mutationFn: ({ edition }: { readonly edition: string | undefined; readonly name: string }) =>
      assessmentBasis
        .exportDictionary({
          params: { dictionaryId },
          query: edition === undefined ? {} : { edition },
        })
        .pipe(
          Effect.flatMap(Stream.runCollect),
          Effect.map((chunks) => new Blob([...chunks] as BlobPart[], { type: SHEET })),
        ),
    onSuccess: (content, { name }) =>
      downloadFile({ filename: fileNameOf([name], '.xlsx'), content, type: SHEET }),
    onError: (error) => void toast.error(refusedWords(error)),
  })
  return {
    exporting,
    download: (fileId: string) => {
      if (identity === undefined) return
      window.location.assign(DictionaryFiles.at({ dictionaryId }).contentUrl(fileId, identity))
    },
  }
}
