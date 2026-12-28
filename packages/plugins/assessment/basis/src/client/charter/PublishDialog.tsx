import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import type { Effect } from 'effect'
import { useQueryClient } from '@tanstack/react-query'
import { Feedback, Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { DatePicker } from '@qualy/ui/date-picker'
import { Input } from '@qualy/ui/input'
import { Switch } from '@qualy/ui/switch'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { useLocale } from '@qualy/web-i18n'
import { useApi, useApiMutation, useApiQuery, useRunApi } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { basisApi, type Charter, type ComparedClause, type Edition } from '../api.ts'
import { refusalWords } from '../words/refusal-words.ts'
import { sumsOf } from './change-sums.ts'
import { charterRead, comparisonRead } from './reads.ts'
import * as m from '#messages'

const styles = stylex.create({
  two: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'repeat(2, minmax(0, 1fr))',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
    gap: 14,
  },
  sums: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 28,
    rowGap: 4,
    paddingBlock: 11,
    paddingInline: 16,
    borderRadius: tokens.radiusLg,
    backgroundColor: tokens.surfaceInset,
    fontSize: 14,
  },
  sum: {
    display: 'flex',
    alignItems: 'baseline',
    gap: 7,
    color: tokens.surfaceMutedForeground,
  },
  many: {
    fontSize: 17,
    fontWeight: 600,
    color: tokens.foreground,
    fontVariantNumeric: 'tabular-nums',
  },
  see: { marginInlineStart: 'auto' },
  offer: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: 16,
    paddingBlockStart: 16,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    fontSize: 14,
    lineHeight: '22px',
  },
  offerName: { display: 'block', fontWeight: 500 },
  offerSays: {
    display: 'block',
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
    textWrap: 'pretty',
  },
  offerKey: { display: 'flex', marginInlineStart: 'auto' },
})

const NO_CHANGES: readonly ComparedClause[] = []

function Sums({
  charter,
  draft,
  onCompare,
}: {
  readonly charter: Charter
  readonly draft: Edition
  readonly onCompare?: (() => void) | undefined
}) {
  const query = useApiQuery(basisApi).assessmentBasis
  const { data } = useQuery(
    query.compareCharterEditions.queryOptions(
      comparisonRead(charter.id, charter.current!.id, draft.id),
    ),
  )
  const { changed, added, removed } = sumsOf(data?.changes ?? NO_CHANGES)
  return (
    <div {...stylex.props(styles.sums)}>
      {(
        [
          [m.change_changed(), changed],
          [m.change_added(), added],
          [m.change_removed(), removed],
        ] as const
      ).map(([word, many]) => (
        <span key={word} {...stylex.props(styles.sum)}>
          {word}
          <span {...stylex.props(styles.many)}>{data === undefined ? '' : many}</span>
        </span>
      ))}
      {onCompare !== undefined && (
        <Button
          variant="ghost"
          size="sm"
          onClick={onCompare}
          className={stylex.props(styles.see).className}
        >
          {m.publish_compare()}
        </Button>
      )}
    </div>
  )
}

/** the last look at an edition before it is what others go by */
function PublishForm({
  charter,
  draft,
  onCompare,
  onDone,
  onClose,
}: {
  readonly charter: Charter
  readonly draft: Edition
  readonly onCompare?: (() => void) | undefined
  readonly onDone: () => void
  readonly onClose: () => void
}) {
  const locale = useLocale()
  const { assessmentBasis } = useApi(basisApi)
  const run = useRunApi()
  const query = useApiQuery(basisApi)
  const queryClient = useQueryClient()
  const [title, setTitle] = useState(draft.title)
  const [code, setCode] = useState(draft.code ?? '')
  const [from, setFrom] = useState(draft.effectiveOn)
  const [open, setOpen] = useState(charter.openOriginal)
  const [failure, setFailure] = useState<string | null>(null)
  const publish = useApiMutation<
    Effect.Success<ReturnType<typeof assessmentBasis.publishCharter>>,
    | Effect.Error<ReturnType<typeof assessmentBasis.describeCharter>>
    | Effect.Error<ReturnType<typeof assessmentBasis.publishCharter>>
  >({
    mutationFn: async () => {
      const params = { charterId: charter.id }
      const said = { title: title.trim(), code: code.trim() || null, effectiveOn: from }
      const same =
        said.title === draft.title && said.code === draft.code && from === draft.effectiveOn
      const { revision } =
        same && draft.drafted.length === 0
          ? draft
          : await run(
              assessmentBasis.describeCharter({
                params,
                payload: {
                  ...said,
                  issuer: draft.issuer,
                  summary: draft.summary,
                  revision: draft.revision,
                },
              }),
            )
      return await run(
        assessmentBasis.publishCharter({ params, payload: { revision, openOriginal: open } }),
      )
    },
    onMutate: () => setFailure(null),
    onSuccess: () => {
      toast.success(m.publish_done({ title: title.trim() }))
      onDone()
    },
    onError: (error) => setFailure(refusalWords(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: query.assessmentBasis.key() }),
  })
  return (
    <FormDialog
      open
      size="medium"
      restfulFocus
      title={m.publish_title({ number: draft.number })}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {m.common_cancel()}
          </Button>
          <Button
            data-testid="charter-publish"
            disabled={title.trim() === '' || publish.isPending}
            onClick={() => publish.mutate()}
          >
            {m.act_publish()}
          </Button>
        </>
      }
    >
      <Field label={m.charter_name()} required>
        {(id) => (
          <Input
            id={id}
            value={title}
            maxLength={255}
            onChange={(event) => setTitle(event.target.value)}
          />
        )}
      </Field>
      <div {...stylex.props(styles.two)}>
        <Field label={m.charter_code()}>
          {(id) => (
            <Input
              id={id}
              value={code}
              maxLength={127}
              placeholder={m.charter_codePlaceholder()}
              onChange={(event) => setCode(event.target.value)}
            />
          )}
        </Field>
        <Field label={m.charter_effective()}>
          {(id) => (
            <DatePicker
              id={id}
              value={from}
              onChange={setFrom}
              localeTag={locale}
              placeholder={m.charter_effectivePlaceholder()}
              clearLabel={m.charter_effectiveClear()}
            />
          )}
        </Field>
      </div>
      {charter.current !== null && <Sums charter={charter} draft={draft} onCompare={onCompare} />}
      <div {...stylex.props(styles.offer)}>
        <span>
          <span {...stylex.props(styles.offerName)}>{m.original_open()}</span>
          <span {...stylex.props(styles.offerSays)}>{m.original_openHint()}</span>
        </span>
        <span {...stylex.props(styles.offerKey)}>
          <Switch checked={open} onCheckedChange={setOpen} aria-label={m.original_open()} />
        </span>
      </div>
      <Feedback message={failure} />
    </FormDialog>
  )
}

/** the same for one of which only the name is known yet: it opens once the charter is there */
export function PublishDialog({
  charterId,
  onCompare,
  onDone,
  onClose,
}: {
  /** null while none is being published */
  readonly charterId: string | null
  readonly onCompare?: () => void
  readonly onDone?: () => void
  readonly onClose: () => void
}) {
  const query = useApiQuery(basisApi).assessmentBasis
  const { data } = useQuery({
    ...query.getCharter.queryOptions(charterRead(charterId ?? '')),
    enabled: charterId !== null,
  })
  if (charterId === null || data?.draft == null || data.id !== charterId) return null
  return (
    <PublishForm
      key={data.draft.revision}
      charter={data}
      draft={data.draft}
      onCompare={onCompare}
      onDone={() => {
        onClose()
        onDone?.()
      }}
      onClose={onClose}
    />
  )
}
