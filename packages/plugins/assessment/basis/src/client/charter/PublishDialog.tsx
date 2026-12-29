import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { useQueryClient } from '@tanstack/react-query'
import { ToldNote } from '@qualy/ui/folio'
import { toast } from '@qualy/ui/toast'
import { useLocale } from '@qualy/web-i18n'
import { useQuery } from '@qualy/web-runtime/query'
import { basisApi, type Charter } from '../api.ts'
import { PublishWindow } from '../kit/PublishWindow.tsx'
import { AiKey } from '../kit/Sparkle.tsx'
import { refusalWords } from '../words/refusal-words.ts'
import { labelOf } from './going-out.ts'
import { charterRead, contentRead } from './reads.ts'
import * as m from '#messages'

/** the last look at a text before it is what questions go by */
export function PublishCharter({
  charter,
  first,
  sums,
  busy,
  loose = false,
  onArrange,
  onPublish,
  onCompare,
  onClose,
}: {
  readonly charter: Charter
  readonly first: string
  readonly sums: readonly string[]
  readonly busy: boolean
  /** nothing in it has a number to refer to it by */
  readonly loose?: boolean
  /** has a model put it in order first; missing where no model may be asked */
  readonly onArrange?: (() => void) | undefined
  readonly onPublish: (label: string) => void
  readonly onCompare?: (() => void) | undefined
  readonly onClose: () => void
}) {
  const fresh = charter.current === null
  return (
    <PublishWindow
      testId="charter-publish"
      title={fresh ? m.charter_publishFirst() : m.dictionary_publishNew()}
      first={fresh ? first : ''}
      placeholder={fresh ? m.version_labelFirst() : m.version_labelNext()}
      sums={sums}
      see={
        fresh || onCompare === undefined ? [] : [{ name: m.publish_compare(), onSee: onCompare }]
      }
      says={charter.uses > 0 ? m.charter_usesKeep() : m.dictionary_publishHint()}
      busy={busy}
      {...(loose ? { go: m.publish_anyway() } : {})}
      {...(loose && onArrange !== undefined
        ? { beside: <AiKey onClick={onArrange}>{m.arrange_title()}</AiKey> }
        : {})}
      onPublish={onPublish}
      onClose={onClose}
    >
      {loose && (
        <ToldNote due>
          {onArrange === undefined ? m.publish_loose() : m.publish_looseAdvice()}
        </ToldNote>
      )}
    </PublishWindow>
  )
}

/** the same out of a list, for one of which only the name is known yet: it opens once the charter is there */
export function PublishDialog({
  charterId,
  onClose,
}: {
  /** null while none is being published */
  readonly charterId: string | null
  readonly onClose: () => void
}) {
  const locale = useLocale()
  const { assessmentBasis } = useApi(basisApi)
  const query = useApiQuery(basisApi).assessmentBasis
  const queryClient = useQueryClient()
  const { data: charter } = useQuery({
    ...query.getCharter.queryOptions(charterRead(charterId ?? '')),
    enabled: charterId !== null,
  })
  const draft = charter?.draft ?? null
  const { data: content } = useQuery({
    ...query.getCharterContent.queryOptions(contentRead(charterId ?? '', draft?.id ?? '')),
    enabled: charterId !== null && draft !== null,
  })
  const publish = useApiMutation({
    mutationFn: (label: string) =>
      assessmentBasis.publishCharter({
        params: { charterId: charterId ?? '' },
        payload: { editionId: draft!.id, revision: draft!.revision, label },
      }),
    onSuccess: () => {
      toast.success(m.publish_done({ title: draft?.title ?? '' }))
      onClose()
    },
    onError: (error) => void toast.error(refusalWords(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: query.key() }),
  })
  if (charterId === null || charter?.id !== charterId || content === undefined) return null
  return (
    <PublishCharter
      key={content.edition.revision}
      charter={charter}
      first={labelOf(content, locale)}
      sums={[]}
      busy={publish.isPending}
      onPublish={(label) => publish.mutate(label)}
      onClose={onClose}
    />
  )
}
