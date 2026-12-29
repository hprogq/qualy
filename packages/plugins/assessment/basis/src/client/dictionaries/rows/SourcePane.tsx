import { useCallback, useEffect, useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { DownloadIcon, XIcon } from 'lucide-react'
import { IconKey } from '@qualy/ui/icon-key'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { useApiQuery, useManifest } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { plainName } from '../../../dictionaries/columns.ts'
import { DictionaryFiles } from '../../../dictionaries/content.ts'
import { basisApi } from '../../api.ts'
import type { Box } from '../../charter/paper-places.ts'
import { Papers, type Wanted } from '../../charter/Papers.tsx'
import type { Mark } from '../../charter/PaperPage.tsx'
import * as m from '#messages'

// A file a dictionary was made of, beside its rows, with the row that is
// looked at marked where it stands on a page.

const styles = stylex.create({
  which: { maxWidth: 220 },
  glyph: { width: 15, height: 15 },
})

/** pictures of the pages may still be on their way for as long after somebody opened them */
const AGAIN = 2_500
const TRIES_MOST = 40

/** a file with pages, as the page of a dictionary knows it */
export interface PagedFile {
  readonly id: string
  readonly name: string
}

const around = ([l, t, r, b]: Box): Box => [
  Math.max(0, l - 8),
  Math.max(0, t - 6),
  Math.min(1000, r + 8),
  Math.min(1000, b + 6),
]

export function SourcePane({
  dictionaryId,
  files,
  sought,
  onDownload,
  onClose,
}: {
  readonly dictionaryId: string
  readonly files: readonly PagedFile[]
  /** what the row that is looked at is called; null while none is */
  readonly sought: string | null
  readonly onDownload: (fileId: string) => void
  readonly onClose: () => void
}) {
  const query = useApiQuery(basisApi).assessmentBasis
  const identity = useManifest().identity
  const [chosen, setChosen] = useState(files[0]?.id ?? '')
  const file = files.find(({ id }) => id === chosen) ?? files[0]
  const { data } = useQuery({
    ...query.getDictionarySource.queryOptions({
      params: { dictionaryId, attachmentId: file?.id ?? '' },
    }),
    enabled: file !== undefined,
    refetchInterval: ({ state }) =>
      state.dataUpdateCount < TRIES_MOST &&
      state.data?.pages.some(({ pictureId }) => pictureId === null)
        ? AGAIN
        : false,
  })
  const pages = useMemo(() => data?.pages ?? [], [data])
  /** where the row stands: every line that has what it is called in it */
  const places = useMemo(() => {
    const plain = sought === null ? '' : plainName(sought)
    const found = new Map<number, readonly Box[]>()
    if (plain === '') return found
    for (const { number, lines } of pages) {
      const own = lines.flatMap(({ text, cells, place }) =>
        place !== null &&
        (cells === undefined
          ? plainName(text).includes(plain)
          : cells.some((cell) => plainName(cell) === plain))
          ? [around(place)]
          : [],
      )
      if (own.length > 0) found.set(number, own)
    }
    return found
  }, [pages, sought])
  const [page] = places.keys()
  const [wanted, setWanted] = useState<Wanted | null>(null)
  useEffect(() => {
    if (page !== undefined) setWanted((before) => ({ page, turn: (before?.turn ?? 0) + 1 }))
  }, [page, sought])
  const marks = useCallback(
    (number: number): readonly Mark[] => (places.get(number) ?? []).map((at) => ({ at })),
    [places],
  )
  const pictureOf = useCallback(
    ({ pictureId }: { readonly pictureId: string | null }) =>
      pictureId === null || identity === undefined
        ? null
        : DictionaryFiles.at({ dictionaryId }).contentUrl(pictureId, identity),
    [dictionaryId, identity],
  )
  if (file === undefined) return null
  return (
    <Papers
      key={file.id}
      {...(files.length < 2
        ? {}
        : {
            title: (
              <Select value={file.id} onValueChange={setChosen}>
                <SelectTrigger
                  size="sm"
                  aria-label={m.paper_title()}
                  className={stylex.props(styles.which).className}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {files.map(({ id, name }) => (
                    <SelectItem key={id} value={id}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ),
          })}
      pages={pages}
      pictureOf={pictureOf}
      marks={marks}
      wanted={wanted}
      ends={
        <>
          <IconKey label={m.act_download()} onClick={() => onDownload(file.id)}>
            <DownloadIcon aria-hidden {...stylex.props(styles.glyph)} />
          </IconKey>
          <IconKey label={m.paper_shut()} onClick={onClose}>
            <XIcon aria-hidden {...stylex.props(styles.glyph)} />
          </IconKey>
        </>
      }
    />
  )
}
