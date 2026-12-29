import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '@qualy/web-runtime/when'
import { Long } from '../../claims/Long.tsx'
import { points } from '../../claims/words.ts'
import { AttachmentLink } from '../../entry/AttachmentLink.tsx'
import type { ReviewDto } from '../dto.ts'
import { Crop } from './Crop.tsx'
import { Determine, Take } from './Determine.tsx'
import { lines } from './filed-styles.ts'
import { AnswerLine, FieldNote, HintMark, type ShowSpots } from './HintMarks.tsx'
import { type Hints, saysMore, SUBJECT, toneOf } from './hints.ts'
import type { Paper } from './papers.ts'
import type { AskedPart, BenchRow } from './rows.ts'
import { revisitOf } from './route.ts'
import type { Passing } from './use-passing.ts'
import { useProposed } from './use-proposed.ts'
import type { WhyHere } from './why-here.ts'
import { filed } from './widths.stylex.ts'
import * as m from '#messages'

// The claim itself, a line to each thing that was answered: whose it is, what
// it was handed in again for, the form's own fields, and what was handed in
// later as fields as well. Beside an answer stands what the reviewer
// determines out of it, and under both, over all their width, whatever there
// is to say of them. What it all comes to stands under the lines, in sight
// however long the form is.

const styles = stylex.create({
  head: {
    position: 'sticky',
    insetBlockStart: 0,
    zIndex: 3,
    display: { default: 'grid', [breakpoints.phone]: 'none' },
    height: 34,
    alignItems: 'center',
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    backgroundColor: tokens.surface,
    fontSize: 12.5,
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  whose: { display: 'flex', flexWrap: 'wrap', columnGap: 10, whiteSpace: 'normal' },
  // in the hand it has a line of its own, and the rest of it the next
  who: { flexBasis: { default: 'auto', [breakpoints.phone]: '100%' }, fontWeight: 600 },
  whoElse: { fontSize: { default: 'inherit', [breakpoints.phone]: 14.5 } },
  // read against the version before it, what changed says so by its name
  moved: {
    display: 'inline-block',
    width: 6,
    height: 6,
    marginInlineStart: 5,
    borderRadius: 3,
    verticalAlign: '0.12em',
    backgroundColor: tokens.foreground,
  },
  was: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 6,
    fontSize: { default: 13, [breakpoints.phone]: 14.5 },
    lineHeight: '21px',
    color: tokens.surfaceMutedForeground,
  },
  files: { display: 'flex', flexDirection: 'column', gap: 8 },
  foot: {
    fontSize: { default: 13, [breakpoints.phone]: 14.5 },
    lineHeight: '21px',
    color: tokens.mutedForeground,
  },
  // ---- what was handed in later ----
  part: {
    paddingBlock: '16px 8px',
    paddingInline: { default: 24, [filed.tight]: 20, [breakpoints.phone]: 16 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  partHead: { display: 'flex', alignItems: 'baseline', gap: 12 },
  partName: { fontWeight: 600 },
  partAt: {
    flexShrink: 0,
    marginInlineStart: 'auto',
    fontSize: 12.5,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  partAwaited: { color: tokens.warningForeground },
  partAsk: {
    marginBlockStart: 2,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
  },
  // ---- what it comes to ----
  worth: {
    display: 'flex',
    boxSizing: 'border-box',
    minHeight: { default: 54, [breakpoints.phone]: 56 },
    flexShrink: 0,
    alignItems: 'center',
    paddingBlock: 6,
    paddingInline: { default: 24, [filed.tight]: 20, [breakpoints.phone]: 16 },
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    backgroundColor: tokens.surface,
  },
  // its figure stands under what was filed
  worthName: {
    width: { default: 114, [filed.tight]: 95, [breakpoints.phone]: 102 },
    flexShrink: 0,
    fontWeight: 600,
  },
  worthSays: {
    minWidth: 0,
    fontSize: 20,
    lineHeight: '28px',
    fontWeight: 600,
    letterSpacing: '-0.01em',
    fontVariantNumeric: 'tabular-nums',
  },
  worthBefore: {
    flexShrink: 0,
    marginInlineStart: 'auto',
    paddingInlineStart: 16,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  worthQuiet: {
    fontSize: 14,
    lineHeight: '20px',
    fontWeight: 400,
    letterSpacing: 'normal',
    color: tokens.mutedForeground,
  },
  worthBad: {
    maxHeight: 96,
    overflowY: 'auto',
    fontSize: 14,
    lineHeight: '20px',
    fontWeight: 500,
    letterSpacing: 'normal',
    color: tokens.danger,
  },
})

interface Reading {
  /** the material does not lie beside it: the place that is spoken of is shown under it */
  readonly crops: boolean
  /** what somebody who looked at the material before has to say of it */
  readonly hints: Hints | null
  /** which of it the reader is at */
  readonly at: string | null
  readonly onShow: ShowSpots
}

/** one line: what it is called, how it came out, what it says, and what is said under it */
function Line({
  id,
  name,
  moved = false,
  judged,
  reading: { crops, hints, at, onShow },
  waits,
  control,
  under,
  children,
}: {
  id: string
  name: ReactNode
  moved?: boolean
  /** the claim is determined here, and there is a column for it */
  judged: boolean
  reading: Reading
  /** nobody has said anything of it yet, and somebody may */
  waits: boolean
  control?: ReactNode
  /** whatever is said of it besides the hint */
  under?: ReactNode
  children: ReactNode
}) {
  const hint = hints?.field(id)
  const tone = hint === undefined ? undefined : toneOf(hint.says)
  const more = saysMore(hint)
  return (
    <div
      role="row"
      data-field={id}
      data-doubt={id}
      data-odd={tone === 'odd' || undefined}
      data-changed={moved || undefined}
      aria-current={at === id || undefined}
      {...stylex.props(lines.grid, !judged && lines.read, lines.row, at === id && lines.at)}
    >
      <div role="rowheader" {...stylex.props(lines.name)}>
        {name}
        {moved && (
          <span role="img" aria-label={m.bench_fieldChanged()} {...stylex.props(styles.moved)} />
        )}
      </div>
      <div role="cell" {...stylex.props(lines.mark)}>
        <HintMark tone={tone} waits={waits && hints?.state === 'working'} />
      </div>
      <div
        role="cell"
        {...stylex.props(lines.says, (!judged || control === undefined) && lines.across)}
      >
        {children}
      </div>
      {control}
      {(more || under !== undefined) && (
        <div role="cell" {...stylex.props(lines.under)}>
          {more && <FieldNote hint={hint!} onShow={onShow} />}
          {under}
        </div>
      )}
      {crops && tone === 'odd' && hint !== undefined && hint.at.length > 0 && (
        <div role="cell" {...stylex.props(lines.crop)}>
          <Crop spots={hint.at} tone={tone} onOpen={() => onShow(hint.field, hint.at, tone)} />
        </div>
      )}
    </div>
  )
}

function Row({
  row,
  judged,
  versus,
  passing,
  reading,
  shared,
  paperOf,
  oldFiles,
}: {
  row: BenchRow
  judged: boolean
  versus: number | null
  passing: Passing
  reading: Reading
  /** the files of the claim that came with another of theirs, too */
  shared: ReactNode
  paperOf: (paper: Paper) => ReactNode
  oldFiles: (ids: readonly string[]) => ReactNode
}) {
  const proposed = useProposed(row, passing, reading.hints)
  const determined = judged && row.determined.length > 0
  const { was } = row
  const said = [
    ...(determined ? proposed.map(({ id, ...one }) => <Take key={id} {...one} />) : []),
    ...(was === null || versus === null
      ? []
      : [
          <div key="was" {...stylex.props(styles.was)}>
            {was.files !== null ? (
              (was.files.length === 0 ? m.bench_wasNoFiles : m.bench_wasFiles)({ no: versus })
            ) : was.says === '' ? (
              m.bench_wasBlank({ no: versus })
            ) : (
              <Long text={m.bench_was({ no: versus, value: was.says })} lines={2} room={22} />
            )}
            {was.files !== null && oldFiles(was.files)}
          </div>,
        ]),
    ...(shared === null ? [] : [<div key="shared">{shared}</div>]),
  ]
  return (
    <Line
      id={row.key}
      name={<Long text={row.name} lines={4} room={6} />}
      moved={was !== null}
      judged={judged}
      reading={reading}
      // files and what only a reviewer fills in are held against nothing
      waits={row.papers === null && row.says !== ''}
      control={determined ? <Determine row={row} passing={passing} /> : undefined}
      under={said.length === 0 ? undefined : said}
    >
      {row.papers !== null && row.papers.length > 0 ? (
        <div {...stylex.props(styles.files)}>{row.papers.map(paperOf)}</div>
      ) : row.reviewersOwn ? (
        <span {...stylex.props(lines.quiet)}>{m.claims_byReviewer()}</span>
      ) : row.says === '' ? (
        <span {...stylex.props(lines.quiet)}>
          {(row.papers === null ? m.claims_blank : m.bench_noFiles)()}
        </span>
      ) : (
        <Long text={row.says} lines={6} room={determined ? 12 : 24} />
      )}
    </Line>
  )
}

/** what was handed in when more was asked for: its pieces are fields like the others */
function LaterPart({
  part,
  reading,
  paperOf,
}: {
  part: AskedPart
  reading: Reading
  paperOf: (paper: Paper) => ReactNode
}) {
  const when = useWhen()
  const answer = reading.hints?.answer(part.id)
  return (
    <>
      <div role="row" data-testid="bench-later" data-ask={part.id} {...stylex.props(styles.part)}>
        <div role="cell">
          <div {...stylex.props(styles.partHead)}>
            <span {...stylex.props(styles.partName)}>
              {part.no === null ? m.bench_later() : m.bench_laterNo({ no: part.no })}
            </span>
            <span {...stylex.props(styles.partAt, part.answeredAt === null && styles.partAwaited)}>
              {part.answeredAt === null
                ? m.bench_laterAwaited()
                : when.moment(Date.parse(part.answeredAt))}
            </span>
          </div>
          <div {...stylex.props(styles.partAsk)}>
            <Long text={m.bench_askedFor({ what: part.instructions })} lines={3} room={30} />
          </div>
          {answer !== undefined && <AnswerLine hint={answer} onShow={reading.onShow} />}
        </div>
      </div>
      {part.rows.map((row) => (
        <Line
          key={row.key}
          id={row.key}
          name={<Long text={row.name} lines={4} room={6} />}
          judged={false}
          reading={reading}
          waits={false}
        >
          {row.papers !== null && row.papers.length > 0 ? (
            <div {...stylex.props(styles.files)}>{row.papers.map(paperOf)}</div>
          ) : row.says === '' ? (
            <span {...stylex.props(lines.quiet)}>
              {(row.awaited
                ? m.bench_laterNotYet
                : row.papers === null
                  ? m.claims_blank
                  : m.bench_noFiles)()}
            </span>
          ) : (
            <Long text={row.says} lines={6} room={24} />
          )}
        </Line>
      ))}
    </>
  )
}

const isJudged = (passing: Passing, decides: boolean) =>
  decides && passing.determination.fields.length > 0

export function FiledTable({
  review,
  rows,
  why,
  asked,
  versus,
  passing,
  decides,
  hints,
  at,
  onShow,
  paperOf,
  oldFiles,
  sharedNote,
  crops = false,
}: {
  review: ReviewDto
  rows: readonly BenchRow[]
  /** why it stands here again, in the words of whoever sent it */
  why: WhyHere | null
  /** what was handed in later */
  asked: readonly AskedPart[]
  /** the version it is read against */
  versus: number | null
  passing: Passing
  /** the reader is the one to decide: what it comes to is theirs to see */
  decides: boolean
  hints: Hints | null
  at: string | null
  onShow: ShowSpots
  paperOf: (paper: Paper) => ReactNode
  oldFiles: (ids: readonly string[]) => ReactNode
  sharedNote: (row: BenchRow) => ReactNode
  /** no paper lies beside the lines: what a hint speaks of is cut out of it and shown under it */
  crops?: boolean
}) {
  const judged = isJudged(passing, decides)
  const reading = { crops, hints, at, onShow }
  return (
    <div role="table" aria-label={m.review_payloadTitle()} data-testid="bench-fields">
      <div role="row" {...stylex.props(lines.grid, !judged && lines.read, styles.head)}>
        <span role="columnheader" aria-label={m.claims_field()} />
        <span role="presentation" />
        <span role="columnheader">{m.bench_colFiled()}</span>
        {judged && <span role="columnheader">{m.bench_colDetermined()}</span>}
      </div>
      <Line id={SUBJECT} name={m.queue_person()} judged={false} reading={reading} waits>
        <span {...stylex.props(styles.whose)}>
          <span {...stylex.props(styles.who)}>{review.participantName}</span>
          {[review.unitName, review.businessNo].map(
            (one) =>
              one !== null && (
                <span
                  key={one}
                  {...(one === review.unitName
                    ? {
                        title: review.unitPath
                          .map((unit) => unit ?? m.review_unitGone())
                          .join(' / '),
                      }
                    : {})}
                  {...stylex.props(lines.quiet, styles.whoElse)}
                >
                  {one}
                </span>
              ),
          )}
        </span>
      </Line>
      {why !== null && (
        <Line
          id={`why:${why.kind}`}
          name={why.title}
          judged={false}
          reading={reading}
          waits={false}
          {...(why.foot === null || why.says.length === 0
            ? {}
            : { under: <span {...stylex.props(styles.foot)}>{why.foot}</span> })}
        >
          <Long text={why.says.join('\n') || (why.foot ?? '')} lines={6} room={24} />
        </Line>
      )}
      {rows.map((row) => (
        <Row
          key={row.key}
          row={row}
          judged={judged}
          versus={versus}
          passing={passing}
          reading={reading}
          shared={sharedNote(row)}
          paperOf={paperOf}
          oldFiles={oldFiles}
        />
      ))}
      {asked.map((part) => (
        <LaterPart key={part.id} part={part} reading={reading} paperOf={paperOf} />
      ))}
    </div>
  )
}

/**
 * What the claim comes to as it is determined now, under its fields and not
 * among them; and what it came to before, once the reviewer has changed it.
 */
export function Worth({ review, passing }: { review: ReviewDto; passing: Passing }) {
  const { determination, worth } = passing
  const { preview, changed, firstAmount } = determination
  // the first to judge it changes what was filed, and whoever comes after what was determined
  const againstFiled =
    revisitOf(review) === null && !review.events.some((event) => event.recognition !== undefined)
  const before =
    changed.length > 0 &&
    preview.kind === 'amount' &&
    firstAmount !== null &&
    firstAmount !== preview.amount
      ? (againstFiled ? m.bench_worthFiled : m.bench_worthBefore)({ amount: points(firstAmount) })
      : null
  return (
    <div
      role="group"
      aria-label={m.bench_worth()}
      data-testid="bench-worth"
      data-worth={preview.kind === 'amount' ? preview.amount : preview.kind}
      {...stylex.props(styles.worth)}
    >
      <span {...stylex.props(styles.worthName)}>{m.bench_worth()}</span>
      <div
        aria-live="polite"
        {...stylex.props(
          styles.worthSays,
          worth.tone === 'quiet' && styles.worthQuiet,
          worth.tone === 'bad' && styles.worthBad,
        )}
      >
        {worth.says}
      </div>
      {before !== null && <span {...stylex.props(styles.worthBefore)}>{before}</span>}
    </div>
  )
}

/** the files an earlier version came with, by their names */
export function OldFiles({ ids }: { ids: readonly string[] }) {
  return ids.map((id) => <AttachmentLink key={id} attachmentId={id} variant="line" />)
}
