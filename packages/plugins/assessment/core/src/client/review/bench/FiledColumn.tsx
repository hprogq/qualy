import { type ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon } from 'lucide-react'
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
import { useLocale } from '@qualy/web-i18n'
import { usePickerWords } from '@qualy/web-i18n/picker-words'
import { AtomicValueField } from '@qualy/web-value-form/InputValueForm'
import { useWhen } from '../../batch/when.ts'
import { points } from '../../claims/words.ts'
import { AttachmentLink } from '../../entry/AttachmentLink.tsx'
import type { Paper } from './papers.ts'
import type { BenchNotice } from './notices.ts'
import type { BenchRow } from './rows.ts'
import type { Passing } from './use-passing.ts'
import * as m from '#messages'

// The claim itself, field by field: what was answered, and beside it what the
// reviewer determines it as. What it comes to stands at the foot, in sight
// however long the form is; what has to be known first stands at the top.

const styles = stylex.create({
  // ---- what has to be known first ----
  notice: {
    marginBlockStart: 12,
    paddingBlock: 12,
    paddingInline: 16,
    borderRadius: 12,
    backgroundColor: tokens.surfaceInset,
    boxShadow: `0 0 0 1px ${tokens.divider}`,
  },
  noticeWarm: {
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 9%, ${tokens.surface})`,
    boxShadow: `0 0 0 1px color-mix(in oklab, ${tokens.warning} 30%, transparent)`,
  },
  noticeHead: { display: 'flex', alignItems: 'baseline', gap: 12, fontWeight: 600 },
  noticeAt: {
    marginInlineStart: 'auto',
    flexShrink: 0,
    fontSize: 12.5,
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
  noticeSays: { margin: 0, marginBlockStart: 3, textWrap: 'pretty', overflowWrap: 'anywhere' },
  noticeFoot: { display: 'flex', alignItems: 'flex-end', gap: 12 },
  noticeMore: {
    minWidth: 0,
    flexGrow: 1,
    margin: 0,
    marginBlockStart: 3,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
    textWrap: 'pretty',
    overflowWrap: 'anywhere',
  },
  version: {
    height: { default: 28, [breakpoints.phone]: 40 },
    flexShrink: 0,
    marginBlockStart: 4,
    marginBlockEnd: -4,
    marginInlineEnd: -6,
    gap: 5,
    paddingInlineStart: 9,
    paddingInlineEnd: 8,
    fontSize: 13,
    fontWeight: 400,
  },
  versionGlyph: { width: 13, height: 13, color: tokens.mutedForeground },
  versionLine: { display: 'flex', width: '100%', minWidth: 190, alignItems: 'baseline', gap: 16 },
  versionAt: { marginInlineStart: 'auto', fontSize: 12.5, color: tokens.mutedForeground },
  // ---- the fields ----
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
  // read against the version before it, what changed is told by its ground
  moved: { backgroundColor: `color-mix(in oklab, ${tokens.warning} 7%, ${tokens.surface})` },
  plain: {
    gridTemplateColumns: {
      default: '104px minmax(0, 1fr)',
      [breakpoints.phone]: '88px minmax(0, 1fr)',
    },
  },
  judged: {
    gridTemplateColumns: {
      default: '104px minmax(0, 1fr) 36%',
      [breakpoints.phone]: '80px minmax(0, 1fr) 124px',
    },
  },
  across: { gridColumnStart: '2', gridColumnEnd: '-1' },
  name: {
    paddingBlock: { default: 6, [breakpoints.phone]: 10 },
    fontSize: { default: 14, [breakpoints.phone]: 14 },
    color: tokens.mutedForeground,
    textWrap: 'pretty',
    overflowWrap: 'anywhere',
  },
  tag: {
    display: 'inline-block',
    marginInlineStart: 6,
    paddingInline: 6,
    borderRadius: 5,
    fontSize: 12,
    lineHeight: '19px',
    color: tokens.surfaceMutedForeground,
    backgroundColor: tokens.surfaceMuted,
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
  files: { display: 'flex', flexDirection: 'column', gap: 8 },
  cell: { position: 'relative', display: 'flex', minWidth: 0, flexDirection: 'column', gap: 6 },
  cellName: { fontSize: 12.5, lineHeight: '18px', color: tokens.mutedForeground },
  first: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 8,
    margin: 0,
    marginBlockStart: -2,
    fontSize: { default: 12.5, [breakpoints.phone]: 13 },
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  back: {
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
    marginBlockStart: -2,
    fontSize: { default: 12.5, [breakpoints.phone]: 13 },
    lineHeight: '18px',
    color: tokens.danger,
  },
  // ---- what it comes to ----
  foot: {
    position: 'sticky',
    insetBlockEnd: 0,
    zIndex: 2,
    marginBlockStart: -1,
    marginInline: { default: -10, [breakpoints.phone]: `calc(-1 * ${layout.pageGutter})` },
    paddingInline: { default: 10, [breakpoints.phone]: layout.pageGutter },
    backgroundColor: tokens.surface,
  },
  worth: {
    display: 'grid',
    columnGap: 12,
    minHeight: 50,
    alignItems: 'center',
    borderBlockStartWidth: 1.5,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.foreground,
  },
  worthName: { fontWeight: 600 },
  worthSays: {
    gridColumnStart: '-2',
    gridColumnEnd: '-1',
    paddingInlineStart: { default: 12, [breakpoints.phone]: 0 },
    fontSize: 18,
    lineHeight: '26px',
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
  },
  worthPlain: { paddingInlineStart: 0 },
  worthQuiet: { fontSize: 14, lineHeight: '20px', fontWeight: 400, color: tokens.mutedForeground },
  worthBad: { fontSize: 13, lineHeight: '18px', fontWeight: 400, color: tokens.danger },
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
          variant="outline"
          title={m.bench_compareHint()}
          data-testid="versus"
          data-versus={versus ?? 'none'}
          className={stylex.props(styles.version).className}
        >
          {versus === null ? m.bench_compareNone() : m.bench_compareWith({ no: versus })}
          <ChevronDownIcon aria-hidden {...stylex.props(styles.versionGlyph)} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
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

export function Notices({
  notices,
  comparison,
}: {
  notices: readonly BenchNotice[]
  comparison: Comparison | null
}) {
  const when = useWhen()
  return notices.map((notice, index) => (
    <div
      key={notice.kind}
      role="note"
      data-testid="bench-notice"
      data-notice={notice.kind}
      {...stylex.props(styles.notice, notice.warm && styles.noticeWarm)}
    >
      <div {...stylex.props(styles.noticeHead)}>
        {notice.title}
        <span {...stylex.props(styles.noticeAt)}>{when.moment(Date.parse(notice.at))}</span>
      </div>
      {notice.says.map((said) => (
        <p key={said} {...stylex.props(styles.noticeSays)}>
          {said}
        </p>
      ))}
      <div {...stylex.props(styles.noticeFoot)}>
        {notice.foot !== null && <p {...stylex.props(styles.noticeMore)}>{notice.foot}</p>}
        {index === 0 && comparison !== null && <VersionChoice comparison={comparison} />}
      </div>
    </div>
  ))
}

function Determine({ row, passing }: { row: BenchRow; passing: Passing }) {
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
            {row.determined.length > 1 && <div {...stylex.props(styles.cellName)}>{name}</div>}
            <AtomicValueField
              hideLabel
              label={m.bench_determinedAs({ name })}
              schema={schema}
              name={id}
              draft={determination.drafts[id]}
              onDraft={(draft) => determination.set(id, draft)}
              locale={locale}
              disabled={determination.locked}
              words={words}
            />
            {typeof problem === 'string' && (
              <p role="alert" {...stylex.props(styles.problem)}>
                {problem}
              </p>
            )}
            {changed && (
              <p {...stylex.props(styles.first)}>
                {determination.saysFirst(id) === row.says
                  ? m.bench_filedAs({ value: determination.saysFirst(id) })
                  : m.bench_openedAs({ value: determination.saysFirst(id) })}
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

function Row({
  row,
  judged,
  versus,
  passing,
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
  /** the files of the claim that came with another of theirs, too */
  shared: ReactNode
  paperOf: (paper: Paper) => ReactNode
  oldFiles: (ids: readonly string[]) => ReactNode
  children?: ReactNode
}) {
  const across = !judged || row.determined.length === 0
  return (
    <div
      role="row"
      data-field={row.key}
      data-changed={row.was !== null || undefined}
      {...stylex.props(
        styles.row,
        judged ? styles.judged : styles.plain,
        row.was !== null && styles.moved,
      )}
    >
      <span role="rowheader" {...stylex.props(styles.name)}>
        {row.name}
      </span>
      <div role="cell" {...stylex.props(styles.says, across && styles.across)}>
        {row.papers !== null && row.papers.length > 0 ? (
          <div {...stylex.props(styles.files)}>{row.papers.map(paperOf)}</div>
        ) : row.reviewersOwn ? (
          <span {...stylex.props(styles.quiet)}>{m.claims_byReviewer()}</span>
        ) : row.says === '' ? (
          <span {...stylex.props(styles.quiet)}>
            {(row.papers === null ? m.claims_blank : m.bench_noFiles)()}
          </span>
        ) : (
          row.says
        )}
        {row.was !== null && versus !== null && (
          <div {...stylex.props(styles.was)}>
            {row.was.files !== null
              ? row.was.files.length === 0
                ? m.bench_wasNoFiles({ no: versus })
                : m.bench_wasFiles({ no: versus })
              : row.was.says === ''
                ? m.bench_wasBlank({ no: versus })
                : m.bench_was({ no: versus, value: row.was.says })}
            {row.was.files !== null && oldFiles(row.was.files)}
          </div>
        )}
        {shared}
        {children}
      </div>
      {judged && row.determined.length > 0 && (
        <div role="cell">
          <Determine row={row} passing={passing} />
        </div>
      )}
    </div>
  )
}

export function FiledTable({
  rows,
  versus,
  passing,
  decides,
  paperOf,
  oldFiles,
  sharedNote,
}: {
  rows: readonly BenchRow[]
  versus: number | null
  passing: Passing
  /** the reader is the one to decide: what it comes to is theirs to see */
  decides: boolean
  paperOf: (paper: Paper) => ReactNode
  oldFiles: (ids: readonly string[]) => ReactNode
  sharedNote: (row: BenchRow) => ReactNode
}) {
  const judged = decides && passing.determination.fields.length > 0
  const { preview } = passing.determination
  return (
    <div role="table" aria-label={m.review_payloadTitle()} data-testid="bench-fields">
      <div role="row" {...stylex.props(styles.head, judged ? styles.judged : styles.plain)}>
        <span role="columnheader">{m.claims_field()}</span>
        <span role="columnheader">{m.claims_filed()}</span>
        {judged && <span role="columnheader">{m.claims_determined()}</span>}
      </div>
      {rows.map((row) => (
        <Row
          key={row.key}
          row={row}
          judged={judged}
          versus={versus}
          passing={passing}
          shared={sharedNote(row)}
          paperOf={paperOf}
          oldFiles={oldFiles}
        />
      ))}
      {decides && (
        <div {...stylex.props(styles.foot)}>
          <div
            role="row"
            data-testid="bench-worth"
            data-worth={preview.kind === 'amount' ? preview.amount : preview.kind}
            aria-live="polite"
            {...stylex.props(styles.worth, judged ? styles.judged : styles.plain)}
          >
            <span role="rowheader" {...stylex.props(styles.worthName)}>
              {m.bench_worth()}
            </span>
            <span
              role="cell"
              {...stylex.props(
                styles.worthSays,
                !judged && styles.worthPlain,
                preview.kind === 'refused'
                  ? styles.worthBad
                  : preview.kind !== 'amount' && styles.worthQuiet,
              )}
            >
              {preview.kind === 'amount'
                ? points(preview.amount)
                : preview.kind === 'refused'
                  ? preview.reason
                  : preview.kind === 'checking'
                    ? m.bench_worthChecking()
                    : preview.kind === 'unavailable'
                      ? m.bench_worthUnavailable()
                      : m.bench_worthOwed()}
            </span>
          </div>
        </div>
      )}
    </div>
  )
}

/** the files an earlier version came with, by their names */
export function OldFiles({ ids }: { ids: readonly string[] }) {
  return ids.map((id) => <AttachmentLink key={id} attachmentId={id} variant="line" />)
}
