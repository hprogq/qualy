import { type ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon, ChevronRightIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useList, useLocale } from '@qualy/web-i18n'
import { usePickerWords } from '@qualy/web-i18n/picker-words'
import { AtomicValueField } from '@qualy/web-value-form/InputValueForm'
import { useWhen } from '@qualy/web-runtime/when'
import { Long } from '../../claims/Long.tsx'
import { AttachmentLink } from '../../entry/AttachmentLink.tsx'
import type { ReviewDto } from '../dto.ts'
import { type FieldHint, type Hints, SUBJECT, toneOf } from './hints.ts'
import {
  AnswerLine,
  FieldHintLines,
  HintMark,
  Proposal,
  type ShowSpots,
  Sparkle,
} from './HintMarks.tsx'
import type { Paper } from './papers.ts'
import type { AskedPart, BenchRow } from './rows.ts'
import type { Passing } from './use-passing.ts'
import { bench } from './widths.stylex.ts'
import { worthWords } from './worth-words.ts'
import type { WhyHere } from './why-here.ts'
import { proposedBy } from './hint-words.ts'
import * as m from '#messages'

// The claim itself, field by field: what was answered, and beside it what the
// reviewer determines out of it, named as it is reached. What was
// handed in later stands after the form's own fields, as fields. What it all
// comes to stands under them, in sight however long the form is.

const styles = stylex.create({
  // ---- why it is here again, where the course of it has no place of its own ----
  why: {
    display: { default: 'none', [bench.narrow]: 'flex' },
    boxSizing: 'border-box',
    width: '100%',
    minHeight: { default: 40, [breakpoints.phone]: 48 },
    alignItems: 'center',
    gap: 10,
    marginBlockStart: 10,
    marginBlockEnd: 4,
    paddingBlock: 6,
    paddingInline: 12,
    borderRadius: 10,
    textAlign: 'start',
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 9%, ${tokens.surface})`,
    outline: 'none',
    boxShadow: {
      default: `inset 0 0 0 1px color-mix(in oklab, ${tokens.warning} 30%, transparent)`,
      ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}`,
    },
    cursor: 'pointer',
  },
  whyTitle: { flexShrink: 0, fontWeight: 600 },
  whySays: {
    minWidth: 0,
    flexGrow: 1,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
  },
  whyGlyph: { width: 15, height: 15, flexShrink: 0, color: tokens.mutedForeground },
  version: {
    height: { default: 26, [breakpoints.phone]: 40 },
    flexShrink: 0,
    marginBlock: { default: 0, [breakpoints.phone]: -4 },
    // under the word it goes with, where there is no room beside it
    marginInlineStart: { default: 0, [breakpoints.phone]: -7 },
    gap: 4,
    paddingInline: 7,
    fontSize: { default: 12.5, [breakpoints.phone]: 13 },
    fontWeight: 400,
    color: tokens.surfaceMutedForeground,
  },
  versionGlyph: { width: 13, height: 13, color: tokens.mutedForeground },
  versionLine: { display: 'flex', width: '100%', minWidth: 190, alignItems: 'baseline', gap: 16 },
  versionAt: { marginInlineStart: 'auto', fontSize: 12.5, color: tokens.mutedForeground },
  // ---- the fields ----
  // the version it is read against is chosen where what was filed is read
  headFiled: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 4 },
  head: {
    position: 'sticky',
    insetBlockStart: 0,
    zIndex: 3,
    display: 'grid',
    columnGap: 12,
    minHeight: 42,
    alignItems: 'center',
    marginInline: { default: 0, [breakpoints.phone]: `calc(-1 * ${layout.pageGutter})` },
    paddingInline: { default: 0, [breakpoints.phone]: layout.pageGutter },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    backgroundColor: tokens.surface,
    fontSize: { default: 12.5, [breakpoints.phone]: 13 },
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  row: {
    display: 'grid',
    columnGap: 12,
    alignItems: 'start',
    marginInline: { default: -10, [breakpoints.phone]: `calc(-1 * ${layout.pageGutter})` },
    paddingBlock: 6,
    paddingInline: { default: 10, [breakpoints.phone]: layout.pageGutter },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  // read against the version before it, what changed says so by its name: a
  // ground of its own was taken for the field that is being looked at
  moved: {
    display: 'inline-block',
    marginBlockStart: 2,
    paddingInline: 6,
    borderRadius: 5,
    fontSize: 12,
    lineHeight: '19px',
    fontWeight: 500,
    color: tokens.warningForeground,
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 16%, transparent)`,
  },
  plain: {
    gridTemplateColumns: {
      default: '96px minmax(0, 1fr)',
      [breakpoints.phone]: '76px minmax(0, 1fr)',
    },
  },
  judged: {
    gridTemplateColumns: {
      default: '96px minmax(0, 1fr) minmax(172px, 40%)',
      [breakpoints.phone]: '76px minmax(0, 1fr) 40%',
    },
  },
  // with a mark between what it is called and what it says
  plainHinted: {
    columnGap: { default: 10, [breakpoints.phone]: 8 },
    gridTemplateColumns: {
      default: '88px 16px minmax(0, 1fr)',
      [breakpoints.phone]: '68px 16px minmax(0, 1fr)',
    },
  },
  judgedHinted: {
    columnGap: { default: 10, [breakpoints.phone]: 8 },
    gridTemplateColumns: {
      default: '88px 16px minmax(0, 1fr) minmax(164px, 38%)',
      [breakpoints.phone]: '68px 16px minmax(0, 1fr) 38%',
    },
  },
  markCell: { paddingBlock: { default: 6, [breakpoints.phone]: 10 } },
  headMark: { display: 'grid', placeItems: 'center' },
  // the material says something else: it is found by going down the column with the eyes
  odd: { backgroundColor: `color-mix(in oklab, ${tokens.warning} 7%, transparent)` },
  across: { gridColumnStart: '2', gridColumnEnd: '-1' },
  acrossHinted: { gridColumnStart: '3', gridColumnEnd: '-1' },
  whose: { display: 'flex', flexWrap: 'wrap', columnGap: 9, whiteSpace: 'normal' },
  name: {
    paddingBlock: { default: 6, [breakpoints.phone]: 10 },
    fontSize: { default: 14, [breakpoints.phone]: 14 },
    color: tokens.mutedForeground,
    textWrap: 'pretty',
    overflowWrap: 'anywhere',
  },
  says: {
    minWidth: 0,
    paddingBlock: { default: 6, [breakpoints.phone]: 10 },
    overflowWrap: 'anywhere',
    whiteSpace: 'pre-wrap',
    textWrap: 'pretty',
  },
  quiet: { color: tokens.mutedForeground },
  was: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 6,
    marginBlockStart: 2,
    fontSize: { default: 12.5, [breakpoints.phone]: 13 },
    lineHeight: '18px',
    color: tokens.surfaceMutedForeground,
  },
  // beside files the words go by the middle of their line, as the files' own names do
  wasFiles: { alignItems: 'center', marginBlockStart: 6 },
  files: { display: 'flex', flexDirection: 'column', gap: 8 },
  cell: {
    position: 'relative',
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    gap: 10,
  },
  cellName: {
    paddingBlockEnd: 4,
    fontSize: { default: 12.5, [breakpoints.phone]: 13 },
    lineHeight: '18px',
    color: tokens.mutedForeground,
    overflowWrap: 'anywhere',
  },
  first: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'baseline',
    columnGap: 8,
    margin: 0,
    marginBlockStart: 6,
    fontSize: { default: 12.5, [breakpoints.phone]: 13 },
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  firstSays: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  back: {
    flexShrink: 0,
    padding: 0,
    fontSize: 'inherit',
    lineHeight: 'inherit',
    color: tokens.surfaceMutedForeground,
    textDecorationLine: 'underline',
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 25%, transparent)`,
    textUnderlineOffset: 3,
    cursor: 'pointer',
  },
  problem: {
    margin: 0,
    marginBlockStart: 6,
    fontSize: { default: 12.5, [breakpoints.phone]: 13 },
    lineHeight: '18px',
    color: tokens.danger,
  },
  // ---- what was handed in later ----
  part: {
    paddingBlockStart: 18,
    paddingBlockEnd: 8,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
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
    display: 'grid',
    boxSizing: 'border-box',
    columnGap: 12,
    minHeight: 50,
    alignItems: 'center',
    paddingBlock: 6,
    backgroundColor: tokens.surface,
  },
  worthName: { fontWeight: 600 },
  worthSays: {
    minWidth: 0,
    gridColumnStart: '-2',
    gridColumnEnd: '-1',
    fontSize: 18,
    lineHeight: '26px',
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
  },
  // whatever it says begins where the figure does
  worthQuiet: { fontSize: 14, lineHeight: '20px', fontWeight: 400, color: tokens.mutedForeground },
  worthBad: {
    maxHeight: 96,
    overflowY: 'auto',
    fontSize: 13,
    lineHeight: '18px',
    fontWeight: 400,
    color: tokens.danger,
  },
})

/** the versions there are to read it against, and which it is read against now */
export interface Comparison {
  readonly versions: readonly { readonly revisionNo: number; readonly at: string }[]
  readonly versus: number | null
  readonly choose: (revisionNo: number | null) => void
}

function VersionChoice({ comparison }: { comparison: Comparison }) {
  const when = useWhen()
  const { versions, versus, choose } = comparison
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          title={m.bench_compareHint()}
          data-testid="versus"
          data-versus={versus ?? 'none'}
          className={stylex.props(styles.version).className}
        >
          {versus === null ? m.bench_compareNone() : m.bench_compareWith({ no: versus })}
          <ChevronDownIcon aria-hidden {...stylex.props(styles.versionGlyph)} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        {versions.map((version) => (
          <DropdownMenuItem key={version.revisionNo} onSelect={() => choose(version.revisionNo)}>
            <span {...stylex.props(styles.versionLine)}>
              {m.review_versionName({ no: version.revisionNo })}
              <span {...stylex.props(styles.versionAt)}>{when.moment(Date.parse(version.at))}</span>
            </span>
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem onSelect={() => choose(null)}>{m.bench_compareNone()}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * Why the claim stands here again, in one line that leads to where it is told
 * in full. Only where the course of it does not stand open beside the claim.
 */
export function WhyLine({ why, onCourse }: { why: WhyHere | null; onCourse: () => void }) {
  if (why === null) return null
  return (
    <button
      type="button"
      data-testid="bench-why-line"
      data-why={why.kind}
      onClick={onCourse}
      {...stylex.props(styles.why)}
    >
      <span {...stylex.props(styles.whyTitle)}>{why.title}</span>
      <span {...stylex.props(styles.whySays)}>{why.says[0] ?? why.foot}</span>
      <ChevronRightIcon aria-hidden {...stylex.props(styles.whyGlyph)} />
    </button>
  )
}

function Determine({
  row,
  passing,
  hints,
}: {
  row: BenchRow
  passing: Passing
  hints: Hints | null
}) {
  const locale = useLocale()
  const words = usePickerWords()
  const { determination } = passing
  return (
    <div {...stylex.props(styles.cell)}>
      {row.determined.map(({ id, name, schema }) => {
        const problem = determination.problemOf(id)
        const changed = determination.changed.includes(id)
        return (
          <div key={id} data-determination={id} data-changed={changed || undefined}>
            {/* two made of one answer have to be told apart before either is reached */}
            {row.determined.length > 1 && (
              <div aria-hidden {...stylex.props(styles.cellName)}>
                {name}
              </div>
            )}
            <AtomicValueField
              hideLabel
              label={m.bench_determinedAs({ name })}
              // what it is called is said beside it as it is reached, and takes no line of its own
              tip={name}
              schema={schema}
              name={id}
              draft={determination.drafts[id]}
              onDraft={(draft) => determination.set(id, draft)}
              locale={locale}
              disabled={determination.locked}
              // one that is still empty as much as one that cannot be taken
              invalid={problem !== undefined}
              words={words}
            />
            {typeof problem === 'string' && (
              <p role="alert" {...stylex.props(styles.problem)}>
                {problem}
              </p>
            )}
            <Proposed id={id} name={name} passing={passing} hints={hints} />
            {changed && (
              <p {...stylex.props(styles.first)}>
                {/* what was filed stands beside it already; what an earlier step made of it does not */}
                <span title={determination.saysFirst(id)} {...stylex.props(styles.firstSays)}>
                  {determination.saysFirst(id) === row.says
                    ? m.bench_differsFromFiled()
                    : m.bench_openedAs({ value: determination.saysFirst(id) })}
                </span>
                <button
                  type="button"
                  onClick={() => determination.reset(id)}
                  {...stylex.props(styles.back)}
                >
                  {m.review_resetToFiled()}
                </button>
              </p>
            )}
          </div>
        )
      })}
    </div>
  )
}

/** the value the material would have it say, for as long as it says another */
function Proposed({
  id,
  name,
  passing: { determination },
  hints,
}: {
  id: string
  name: string
  passing: Passing
  hints: Hints | null
}) {
  const listed = useList()
  const value = hints?.proposed(id)
  if (value === undefined || determination.locked) return null
  const says = determination.say(id, value.value)
  if (says === determination.saysNow(id)) return null
  return (
    <Proposal
      name={name}
      says={says}
      from={proposedBy(value, listed)}
      disabled={determination.locked}
      onTake={() => determination.take(id, value.value)}
    />
  )
}

/** which grid a row stands in: with a column for what is determined, and one for the marks */
const gridOf = (judged: boolean, hinted: boolean) =>
  hinted
    ? judged
      ? styles.judgedHinted
      : styles.plainHinted
    : judged
      ? styles.judged
      : styles.plain

function Mark({ hint, waits }: { hint: FieldHint | undefined; waits: boolean }) {
  return (
    <div role="cell" {...stylex.props(styles.markCell)}>
      <HintMark tone={hint === undefined ? undefined : toneOf(hint.says)} waits={waits} />
    </div>
  )
}

/** whose claim it is, held against whose the material is */
function SubjectRow({
  review,
  hints,
  judged,
  onShow,
}: {
  review: ReviewDto
  hints: Hints
  judged: boolean
  onShow: ShowSpots
}) {
  const hint = hints.field(SUBJECT)
  const odd = hint?.says === 'differs'
  return (
    <div
      role="row"
      data-field={SUBJECT}
      data-odd={odd || undefined}
      {...stylex.props(styles.row, gridOf(judged, true), odd && styles.odd)}
    >
      <div role="rowheader" {...stylex.props(styles.name)}>
        {m.queue_person()}
      </div>
      <Mark hint={hint} waits={hints.state === 'working'} />
      <div role="cell" {...stylex.props(styles.says, styles.acrossHinted)}>
        <span {...stylex.props(styles.whose)}>
          {review.participantName}
          {[review.unitName, review.businessNo].map(
            (one) =>
              one !== null && (
                <span key={one} {...stylex.props(styles.quiet)}>
                  {one}
                </span>
              ),
          )}
        </span>
        {hint !== undefined && <FieldHintLines hint={hint} onShow={onShow} />}
      </div>
    </div>
  )
}

function Row({
  row,
  judged,
  versus,
  passing,
  hints,
  onShow,
  shared,
  paperOf,
  oldFiles,
  children,
}: {
  row: BenchRow
  /** the claim is determined here, and there is a column for it */
  judged: boolean
  versus: number | null
  passing: Passing
  hints: Hints | null
  onShow: ShowSpots
  /** the files of the claim that came with another of theirs, too */
  shared: ReactNode
  paperOf: (paper: Paper) => ReactNode
  oldFiles: (ids: readonly string[]) => ReactNode
  children?: ReactNode
}) {
  const across = !judged || row.determined.length === 0
  const hint = hints?.field(row.key)
  const odd = hint?.says === 'differs'
  return (
    <div
      role="row"
      data-field={row.key}
      data-changed={row.was !== null || undefined}
      data-odd={odd || undefined}
      {...stylex.props(styles.row, gridOf(judged, hints !== null), odd && styles.odd)}
    >
      <div role="rowheader" {...stylex.props(styles.name)}>
        <Long text={row.name} lines={4} room={6} />
        {row.was !== null && <span {...stylex.props(styles.moved)}>{m.bench_fieldChanged()}</span>}
      </div>
      {hints !== null && (
        <Mark
          hint={hint}
          // files and what only a reviewer fills in are held against nothing
          waits={hints.state === 'working' && row.papers === null && row.says !== ''}
        />
      )}
      <div
        role="cell"
        {...stylex.props(
          styles.says,
          across && (hints === null ? styles.across : styles.acrossHinted),
        )}
      >
        {row.papers !== null && row.papers.length > 0 ? (
          <div {...stylex.props(styles.files)}>{row.papers.map(paperOf)}</div>
        ) : row.reviewersOwn ? (
          <span {...stylex.props(styles.quiet)}>{m.claims_byReviewer()}</span>
        ) : row.says === '' ? (
          <span {...stylex.props(styles.quiet)}>
            {(row.papers === null ? m.claims_blank : m.bench_noFiles)()}
          </span>
        ) : (
          <Long text={row.says} lines={6} room={across ? 24 : 12} />
        )}
        {hint !== undefined && <FieldHintLines hint={hint} onShow={onShow} />}
        {row.was !== null && versus !== null && (
          <div {...stylex.props(styles.was, row.was.files !== null && styles.wasFiles)}>
            {row.was.files !== null ? (
              row.was.files.length === 0 ? (
                m.bench_wasNoFiles({ no: versus })
              ) : (
                m.bench_wasFiles({ no: versus })
              )
            ) : row.was.says === '' ? (
              m.bench_wasBlank({ no: versus })
            ) : (
              <Long text={m.bench_was({ no: versus, value: row.was.says })} lines={3} room={13} />
            )}
            {row.was.files !== null && oldFiles(row.was.files)}
          </div>
        )}
        {shared}
        {children}
      </div>
      {judged && row.determined.length > 0 && (
        <div role="cell">
          <Determine row={row} passing={passing} hints={hints} />
        </div>
      )}
    </div>
  )
}

/** what was handed in when more was asked for: its pieces are fields like the others */
function LaterPart({
  part,
  hints,
  onShow,
  paperOf,
}: {
  part: AskedPart
  hints: Hints | null
  onShow: ShowSpots
  paperOf: (paper: Paper) => ReactNode
}) {
  const when = useWhen()
  const answer = hints?.answer(part.id)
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
          {answer !== undefined && <AnswerLine hint={answer} onShow={onShow} />}
        </div>
      </div>
      {part.rows.map((row) => (
        <div
          key={row.key}
          role="row"
          data-field={row.key}
          {...stylex.props(styles.row, styles.plain)}
        >
          <div role="rowheader" {...stylex.props(styles.name)}>
            <Long text={row.name} lines={4} room={6} />
          </div>
          <div role="cell" {...stylex.props(styles.says)}>
            {row.papers !== null && row.papers.length > 0 ? (
              <div {...stylex.props(styles.files)}>{row.papers.map(paperOf)}</div>
            ) : row.says === '' ? (
              <span {...stylex.props(styles.quiet)}>
                {(row.awaited
                  ? m.bench_laterNotYet
                  : row.papers === null
                    ? m.claims_blank
                    : m.bench_noFiles)()}
              </span>
            ) : (
              <Long text={row.says} lines={6} room={24} />
            )}
          </div>
        </div>
      ))}
    </>
  )
}

const isJudged = (passing: Passing, decides: boolean) =>
  decides && passing.determination.fields.length > 0

export function FiledTable({
  review,
  rows,
  asked,
  comparison,
  passing,
  decides,
  hints,
  onShow,
  paperOf,
  oldFiles,
  sharedNote,
}: {
  review: ReviewDto
  rows: readonly BenchRow[]
  /** what was handed in later */
  asked: readonly AskedPart[]
  comparison: Comparison | null
  passing: Passing
  /** the reader is the one to decide: what it comes to is theirs to see */
  decides: boolean
  /** what somebody who looked at the material before has to say of it */
  hints: Hints | null
  onShow: ShowSpots
  paperOf: (paper: Paper) => ReactNode
  oldFiles: (ids: readonly string[]) => ReactNode
  sharedNote: (row: BenchRow) => ReactNode
}) {
  const judged = isJudged(passing, decides)
  return (
    <div role="table" aria-label={m.review_payloadTitle()} data-testid="bench-fields">
      <div role="row" {...stylex.props(styles.head, gridOf(judged, hints !== null))}>
        <span role="columnheader">{m.claims_field()}</span>
        {hints !== null && (
          <span
            role="columnheader"
            aria-label={hints.name}
            title={hints.name}
            {...stylex.props(styles.headMark)}
          >
            <Sparkle />
          </span>
        )}
        <span role="columnheader" {...stylex.props(styles.headFiled)}>
          {m.claims_filed()}
          {comparison !== null && <VersionChoice comparison={comparison} />}
        </span>
        {judged && <span role="columnheader">{m.claims_determined()}</span>}
      </div>
      {hints !== null && (
        <SubjectRow review={review} hints={hints} judged={judged} onShow={onShow} />
      )}
      {rows.map((row) => (
        <Row
          key={row.key}
          row={row}
          judged={judged}
          hints={hints}
          onShow={onShow}
          versus={comparison?.versus ?? null}
          passing={passing}
          shared={sharedNote(row)}
          paperOf={paperOf}
          oldFiles={oldFiles}
        />
      ))}
      {asked.map((part) => (
        <LaterPart key={part.id} part={part} hints={hints} onShow={onShow} paperOf={paperOf} />
      ))}
    </div>
  )
}

/** what the claim comes to as it is determined now, under its fields and not among them */
export function Worth({
  passing,
  hinted,
  xstyle,
}: {
  passing: Passing
  /** there is a column of marks above it, and it stands under the same edges */
  hinted: boolean
  xstyle?: stylex.StyleXStyles
}) {
  const { preview } = passing.determination
  const judged = isJudged(passing, true)
  const worth = worthWords(passing.determination)
  return (
    <div
      role="group"
      aria-label={m.bench_worth()}
      data-testid="bench-worth"
      data-worth={preview.kind === 'amount' ? preview.amount : preview.kind}
      {...stylex.props(styles.worth, gridOf(judged, hinted), xstyle)}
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
    </div>
  )
}

/** the files an earlier version came with, by their names */
export function OldFiles({ ids }: { ids: readonly string[] }) {
  return ids.map((id) => <AttachmentLink key={id} attachmentId={id} variant="line" />)
}
