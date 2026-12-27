import { useState } from 'react'
import { Effect, Stream } from 'effect'
import * as stylex from '@stylexjs/stylex'
import { formatPlatformFailure as formatError, useList } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation } from '@qualy/web-runtime'
import { Feedback, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { downloadFile, fileNameOf } from '@qualy/ui/download'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { STATISTIC_PARTS, type StatisticPart } from '../../statistics/kinds.ts'
import { amountOf } from '../../statistics/figures.ts'
import { assessmentApi } from '../api.ts'
import { dayKeyOf } from '@qualy/ui/instant'
import { useWhen } from '@qualy/web-runtime/when'
import { useClockZone } from '@qualy/web-runtime/when'
import type { BatchDto } from '../phase/model.ts'
import type { FrameDto } from './dto.ts'
import { quotaOf } from './reads.ts'
import type { StatisticsAt } from './use-place.ts'
import type { Scope } from './use-scope.ts'
import * as m from '#messages'

// A copy of the statistics as a workbook: of what is read on the page, over
// the people it is read of, as much of it as somebody ticks.

const styles = stylex.create({
  list: { marginBlockStart: -4 },
  part: {
    display: 'flex',
    gap: 12,
    paddingBlock: 11,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    cursor: 'pointer',
  },
  box: { flexShrink: 0, marginBlockStart: 2 },
  name: { display: 'block', fontWeight: 500 },
  about: { display: 'block', fontSize: 13, lineHeight: '20px', color: tokens.mutedForeground },
  note: { margin: 0, fontSize: 13, lineHeight: '20px', color: tokens.surfaceMutedForeground },
  foot: { display: 'flex', width: '100%', justifyContent: 'flex-end', gap: 10 },
})

const SHEET = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

const PART: Readonly<
  Record<StatisticPart, { readonly name: () => string; readonly about: () => string }>
> = {
  scores: { name: m.statistics_partScores, about: m.statistics_partScoresAbout },
  items: { name: m.statistics_partItems, about: m.statistics_partItemsAbout },
  reviews: { name: m.statistics_partReviews, about: m.statistics_partReviewsAbout },
}

export function ExportStatistics({
  open,
  batch,
  frame,
  at,
  scope,
  asOf,
  onClose,
}: {
  open: boolean
  batch: BatchDto
  frame: FrameDto | undefined
  at: StatisticsAt
  scope: Scope
  asOf: string | undefined
  onClose: () => void
}) {
  const api = useApi(assessmentApi)
  const when = useWhen()
  const zone = useClockZone()
  const listed = useList()
  const [taken, setTaken] = useState<Readonly<Record<StatisticPart, boolean>>>({
    scores: true,
    items: true,
    reviews: true,
  })
  const [problem, setProblem] = useState<string | null>(null)
  const parts = STATISTIC_PARTS.filter((part) => taken[part])
  const source = frame?.copies.find(({ id }) => id === at.source)?.name ?? m.statistics_live()
  const take = useApiMutation({
    mutationFn: () =>
      api.assessment
        .exportStatistics({
          params: { batchId: batch.id },
          payload: {
            parts,
            ...(at.source === null ? {} : { source: at.source }),
            ...(at.unitIds.length === 0 ? {} : { unitIds: at.unitIds }),
            ...quotaOf(at.quota),
            within: amountOf(at.within),
          },
        })
        .pipe(
          Effect.flatMap(Stream.runCollect),
          Effect.map((chunks) => new Blob([...chunks] as BlobPart[], { type: SHEET })),
        ),
    onSuccess: (content) => {
      downloadFile({
        filename: fileNameOf(
          [batch.name, m.statistics_title(), dayKeyOf(Date.now(), zone)],
          '.xlsx',
        ),
        content,
        type: SHEET,
      })
      toast.success(m.statistics_exported())
      onClose()
    },
    onError: (error) =>
      setProblem(
        error._tag === 'ASSESSMENT_KEPT_ROUND_NOT_FOUND'
          ? m.statistics_copyGoneExport()
          : formatError(error),
      ),
  })
  return (
    <FormDialog
      open={open}
      title={m.statistics_exportTitle()}
      description={m.statistics_exportAbout({
        source,
        at: asOf === undefined ? '' : when.moment(Date.parse(asOf)),
        whom: scope.names === null ? scope.name : listed(scope.names),
      })}
      restfulFocus
      onClose={take.isPending ? () => {} : onClose}
      footer={
        <div {...stylex.props(styles.foot)}>
          <Button variant="outline" disabled={take.isPending} onClick={onClose}>
            {commonMessages.action_cancel()}
          </Button>
          <Button
            data-testid="statistics-take"
            disabled={take.isPending || parts.length === 0}
            onClick={() => {
              setProblem(null)
              take.mutate()
            }}
          >
            {take.isPending ? m.records_exporting() : m.statistics_exportGo()}
          </Button>
        </div>
      }
    >
      <div role="group" aria-label={m.statistics_exportTitle()} {...stylex.props(styles.list)}>
        {STATISTIC_PARTS.map((part) => (
          <label key={part} {...stylex.props(styles.part)}>
            <span {...stylex.props(styles.box)}>
              <Checkbox
                checked={taken[part]}
                onCheckedChange={() => setTaken({ ...taken, [part]: !taken[part] })}
              />
            </span>
            <span>
              <span {...stylex.props(styles.name)}>{PART[part].name()}</span>
              <span {...stylex.props(styles.about)}>{PART[part].about()}</span>
            </span>
          </label>
        ))}
      </div>
      <p {...stylex.props(styles.note)}>{m.statistics_exportNote()}</p>
      <Feedback message={problem} tone="error" />
    </FormDialog>
  )
}
