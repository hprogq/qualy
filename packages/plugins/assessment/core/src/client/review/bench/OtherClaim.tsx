import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { FileIcon } from 'lucide-react'
import { useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { useWhen } from '@qualy/web-runtime/when'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { generated } from '@qualy/ui/generated'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { OtherClaimFiles } from '../../../attachment/contexts.ts'
import { assessmentApi } from '../../api.ts'
import { Long } from '../../claims/Long.tsx'
import { points } from '../../claims/words.ts'
import { RecoveringImage } from '../../entry/AttachmentPhotos.tsx'
import { AttachmentScope } from '../../entry/AttachmentScope.tsx'
import { answerOf, displayValueOf, fieldsOf, LOOKS_LIKE_A_PHOTOGRAPH } from '../../entry/model.ts'
import { useAttachmentDescriptor } from '../../entry/use-attachment-descriptor.ts'
import { FiledOutline } from '../../outline/FaceOutline.tsx'
import type { OtherClaimDto, OtherFilingDto, ReviewDto } from '../dto.ts'
import { comparedOf, type Said } from './compared.ts'
import { HintMark, Sparkle } from './HintMarks.tsx'
import { OTHER_STATE_WORD } from './other-words.ts'
import { numbered, type Paper } from './papers.ts'
import { PaperView } from './PaperPane.tsx'
import { PieceFrame } from './PieceFrame.tsx'
import { isAgain, type Repeat } from './repeats.ts'
import { showPaper } from './show-paper.ts'
import * as m from '#messages'

// Another claim of the same person, opened where the papers lie: line by line
// beside the one that is judged, where it may be the same thing again, or
// whole and by itself.

const styles = stylex.create({
  sheet: {
    paddingBlock: '18px 28px',
    paddingInline: { default: 26, [breakpoints.phone]: layout.pageGutter },
  },
  // ---- what it has to do with the claim that is judged ----
  told: {
    display: 'flex',
    alignItems: 'baseline',
    gap: 8,
    margin: 0,
    paddingBlockEnd: 12,
    lineHeight: '22px',
    textWrap: 'var(--q-tidy-wrap)',
  },
  toldBy: { flexShrink: 0, fontWeight: 500 },
  toldMark: { alignSelf: 'flex-start', marginBlockStart: 3 },
  // ---- side by side ----
  table: {
    width: '100%',
    tableLayout: 'fixed',
    borderCollapse: 'collapse',
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '21px',
  },
  names: { width: { default: 108, [breakpoints.phone]: 84 } },
  cell: {
    paddingBlock: 7.5,
    paddingInlineEnd: 14,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    verticalAlign: 'top',
    textAlign: 'start',
    fontWeight: 400,
    overflowWrap: 'anywhere',
  },
  head: { paddingBlock: 6, fontSize: 13, color: tokens.mutedForeground },
  name: { fontSize: { default: 13.5, [breakpoints.phone]: 14 }, color: tokens.mutedForeground },
  figure: { fontWeight: 600, fontVariantNumeric: 'tabular-nums' },
  same: {
    marginInlineStart: -4,
    paddingBlock: 1,
    paddingInline: 4,
    borderRadius: 4,
    color: 'inherit',
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 26%, transparent)`,
    boxDecorationBreak: 'clone',
  },
  quiet: { color: tokens.mutedForeground },
  figures: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
    columnGap: { default: 16, [breakpoints.phone]: 10 },
    rowGap: 18,
    marginBlockStart: 20,
    alignItems: 'start',
  },
  paper: {
    display: 'block',
    width: '100%',
    padding: 0,
    textAlign: 'start',
    borderRadius: 8,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  image: {
    display: 'block',
    width: '100%',
    height: 'auto',
    minHeight: 80,
    borderRadius: 7,
    backgroundColor: tokens.surfaceMuted,
    boxShadow: `0 0 0 1px ${tokens.divider}, 0 12px 26px -14px rgb(0 0 0 / 0.35)`,
  },
  file: {
    display: 'grid',
    height: 120,
    placeItems: 'center',
    borderRadius: 7,
    color: tokens.mutedForeground,
    backgroundColor: tokens.surfaceMuted,
  },
  fileGlyph: { width: 22, height: 22 },
  caption: {
    display: 'block',
    marginBlockStart: 8,
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
    overflowWrap: 'anywhere',
  },
  // ---- by itself ----
  facts: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'minmax(0, 1.15fr) minmax(0, 1fr)',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
    columnGap: 28,
    margin: 0,
    marginBlockEnd: 8,
  },
  fact: { display: 'flex', gap: 12, paddingBlock: 5, lineHeight: '21px' },
  factWide: { gridColumnStart: 1, gridColumnEnd: -1 },
  factName: {
    width: { default: 80, [breakpoints.phone]: 84 },
    flexShrink: 0,
    fontSize: { default: 13.5, [breakpoints.phone]: 14 },
    color: tokens.mutedForeground,
    overflowWrap: 'anywhere',
  },
  factSays: { minWidth: 0, margin: 0, flexGrow: 1, overflowWrap: 'anywhere' },
  // ---- what to do about it ----
  twice: {
    display: 'flex',
    flexShrink: 0,
    minHeight: { default: 50, [breakpoints.phone]: 64 },
    alignItems: 'center',
    gap: 12,
    paddingInline: { default: '22px 12px', [breakpoints.phone]: `${layout.pageGutter} 12px` },
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
    backgroundColor: tokens.surface,
  },
  twiceSays: { minWidth: 0, color: tokens.surfaceMutedForeground },
  twiceKey: {
    height: { default: 34, [breakpoints.phone]: 44 },
    flexShrink: 0,
    marginInlineStart: 'auto',
  },
})

function useOtherFiling(instanceId: string, entryId: string) {
  const query = useApiQuery(assessmentApi)
  return useQuery({
    ...query.assessment.getOtherClaim.queryOptions({ params: { instanceId, entryId } }),
    placeholderData: undefined,
  })
}

/** every file of it, each under the field it answers */
const papersOfOther = (claim: OtherFilingDto): readonly Paper[] => {
  const payload = (claim.payload ?? {}) as Record<string, unknown>
  return numbered([
    ...fieldsOf(claim.form.formConfig).flatMap(({ type, key, label }) => {
      const held = type === 'attachment' ? answerOf(payload, key) : undefined
      return Array.isArray(held)
        ? held.map((id) => ({ id: String(id), added: false, of: label }))
        : []
    }),
    ...claim.later.flatMap(({ label, files }) =>
      files.map((id) => ({ id, added: true, of: label })),
    ),
    ...claim.files.map(({ id, added }) => ({ id, added, of: null })),
  ]).filter(({ id }) => claim.files.some((file) => file.id === id))
}

/** what it has to do with the claim that is judged, in one sentence */
function Told({ claim, repeat }: { claim: OtherFilingDto; repeat: Repeat | undefined }) {
  if (repeat?.note != null)
    return (
      <p {...stylex.props(styles.told)}>
        <span {...stylex.props(styles.toldMark)}>
          <Sparkle />
        </span>
        <span {...stylex.props(generated.ink, styles.toldBy)}>{m.bench_compareBy()}</span>
        <span>{repeat.note}</span>
      </p>
    )
  return claim.sameFile ? (
    <p {...stylex.props(styles.told)}>
      <HintMark tone="odd" />
      {m.bench_usesSameFile()}
    </p>
  ) : null
}

/** a file of one of the two, as large as half the room; pressed, it is read whole */
function Figure({ id, whose, onOpen }: { id: string; whose: string; onOpen: () => void }) {
  const file = useAttachmentDescriptor(id)
  const { metadata } = file
  const name = metadata?.filename ?? m.entry_fileUnnamed()
  const picture = metadata !== undefined && LOOKS_LIKE_A_PHOTOGRAPH.has(metadata.declaredMime)
  return (
    <button type="button" onClick={onOpen} {...stylex.props(styles.paper)}>
      {picture ? (
        <RecoveringImage
          src={file.contentUrl}
          alt=""
          loading="lazy"
          decoding="async"
          renew={file.renew}
          {...stylex.props(styles.image)}
        />
      ) : (
        <span {...stylex.props(styles.file)}>
          <FileIcon aria-hidden {...stylex.props(styles.fileGlyph)} />
        </span>
      )}
      <span {...stylex.props(styles.caption)}>{m.bench_paperOf({ whose, name })}</span>
    </button>
  )
}

const saysOf = (says: string) =>
  says === '' ? <span {...stylex.props(styles.quiet)}>{m.claims_blank()}</span> : says

/** what only one of the two was asked */
function Alone({ said }: { said: readonly Said[] }) {
  return said.map(({ name, says }) => (
    <div key={name}>
      <span {...stylex.props(styles.quiet)}>{name}</span> {says}
    </div>
  ))
}

/** the two of them line by line, and their papers beside each other */
function Compared({
  claim,
  repeat,
  review,
  batchName,
  worth,
  papers,
  sharedFiles,
  onPaper,
  onOwnPaper,
}: {
  claim: OtherFilingDto
  repeat: Repeat | undefined
  review: ReviewDto
  batchName: string
  /** what the judged claim comes to as it is determined now; empty where nobody can say */
  worth: string
  papers: readonly Paper[]
  /** the files of the judged claim that came with this one as well */
  sharedFiles: ReadonlySet<string>
  onPaper: (n: number) => void
  onOwnPaper: (n: number) => void
}) {
  const when = useWhen()
  const { both, ...alone } = comparedOf(
    { formConfig: review.form.formConfig, payload: review.revision.payload },
    { formConfig: claim.form.formConfig, payload: claim.payload },
  )
  // one that was filed in a field is on its line already
  const numbers = (repeat?.numbers ?? []).filter(
    (number) => !both.some(({ same, mine }) => same && lettersOf(mine).includes(number)),
  )
  const told = (name: string, mine: ReactNode, theirs: ReactNode, same = false) => ({
    name,
    mine,
    theirs,
    same,
  })
  const at = (iso: string) => when.moment(Date.parse(iso))
  const rows = [
    told(m.bench_otherBatch(), batchName, claim.batch?.name ?? batchName),
    told(m.queue_item(), review.itemTitle, claim.itemTitle),
    ...numbers.map((number) => told(m.bench_number(), number, number, true)),
    ...both.map(({ name, mine, theirs, same }) => told(name, saysOf(mine), saysOf(theirs), same)),
    ...(alone.mine.length + alone.theirs.length === 0
      ? []
      : [told(m.bench_otherFields(), <Alone said={alone.mine} />, <Alone said={alone.theirs} />)]),
    told(m.queue_filed(), at(review.submittedAt), at(claim.submittedAt)),
    told(m.bench_otherState(), m.bench_stateReview(), OTHER_STATE_WORD[claim.state]()),
    told(
      m.bench_worth(),
      worth,
      claim.worth === null ? null : (
        <span {...stylex.props(styles.figure)}>{points(claim.worth)}</span>
      ),
    ),
  ]
  // the ones that are in both lie beside each other
  const own = papers.toSorted(
    (a, b) => Number(sharedFiles.has(b.id)) - Number(sharedFiles.has(a.id)),
  )
  const isSame = (id: string) => claim.files.some((file) => file.id === id && file.same)
  const theirs = papersOfOther(claim).toSorted(
    (a, b) => Number(isSame(b.id)) - Number(isSame(a.id)),
  )
  return (
    <>
      <table data-testid="other-compared" {...stylex.props(styles.table)}>
        <colgroup>
          <col {...stylex.props(styles.names)} />
          <col />
          <col />
        </colgroup>
        <thead>
          <tr>
            <td {...stylex.props(styles.cell, styles.head)} />
            <th scope="col" {...stylex.props(styles.cell, styles.head)}>
              {m.bench_thisClaim()}
            </th>
            <th scope="col" {...stylex.props(styles.cell, styles.head)}>
              {m.bench_thatClaim()}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ name, mine, theirs: said, same }, n) => (
            <tr key={`${name} ${String(n)}`} data-same={same || undefined}>
              <th scope="row" {...stylex.props(styles.cell, styles.name)}>
                {name}
              </th>
              {[mine, said].map((says, side) => (
                <td key={side} {...stylex.props(styles.cell)}>
                  {same ? <mark {...stylex.props(styles.same)}>{says}</mark> : says}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {own.length + theirs.length > 0 && (
        <div {...stylex.props(styles.figures)}>
          {Array.from({ length: Math.max(own.length, theirs.length) }, (_, n) => [
            own[n] === undefined ? (
              <span key={`own ${String(n)}`} />
            ) : (
              <Figure
                key={`own ${own[n].id}`}
                id={own[n].id}
                whose={m.bench_thisClaim()}
                onOpen={() => onOwnPaper(own[n]!.n)}
              />
            ),
            theirs[n] === undefined ? (
              <span key={`other ${String(n)}`} />
            ) : (
              <Figure
                key={`other ${theirs[n].id}`}
                id={theirs[n].id}
                whose={m.bench_thatClaim()}
                onOpen={() => onPaper(theirs[n]!.n)}
              />
            ),
          ])}
        </div>
      )}
    </>
  )
}

/** a number as those are kept that stand in both: its letters and figures alone */
const lettersOf = (text: string) =>
  text
    .normalize('NFKC')
    .toUpperCase()
    .replace(/[/._-]/g, '')

/** longer than this it has a line to itself */
const HALF = 22

function Fact({
  name,
  children,
  wide = false,
}: {
  name: string
  children: ReactNode
  wide?: boolean
}) {
  return (
    <div {...stylex.props(styles.fact, wide && styles.factWide)}>
      <dt {...stylex.props(styles.factName)}>{name}</dt>
      <dd {...stylex.props(styles.factSays)}>{children}</dd>
    </div>
  )
}

/** all of it by itself: what was filed, and every paper of it one under the other */
function Whole({ claim, batchName }: { claim: OtherFilingDto; batchName: string }) {
  const when = useWhen()
  const payload = (claim.payload ?? {}) as Record<string, unknown>
  const words = { yes: m.recognition_yes(), no: m.recognition_no() }
  const said = [
    ...fieldsOf(claim.form.formConfig).flatMap((field) => {
      const says =
        field.type === 'attachment'
          ? ''
          : displayValueOf(field, answerOf(payload, field.key), words)
      return says === '' ? [] : [{ key: field.key, name: field.label, says }]
    }),
    ...(claim.note === null || claim.note === ''
      ? []
      : [{ key: 'note', name: m.entry_note(), says: claim.note }]),
  ]
  // what was asked for later, as fields; a file of it lies among the papers under its own name
  const later = claim.later.filter(({ files }) => files.length === 0)
  const papers = papersOfOther(claim)
  return (
    <>
      <dl {...stylex.props(styles.facts)}>
        <Fact name={m.bench_otherBatch()}>{claim.batch?.name ?? batchName}</Fact>
        <Fact name={m.queue_item()}>{claim.itemTitle}</Fact>
        <Fact name={m.bench_otherState()}>{OTHER_STATE_WORD[claim.state]()}</Fact>
        {claim.worth !== null && (
          <Fact name={m.bench_worth()}>
            <span {...stylex.props(styles.figure)}>{points(claim.worth)}</span>
          </Fact>
        )}
        <Fact name={m.queue_filed()}>{when.moment(Date.parse(claim.submittedAt))}</Fact>
        {said.map(({ key, name, says }) => (
          <Fact key={key} name={name} wide={says.length > HALF}>
            <Long text={says} lines={6} room={24} />
          </Fact>
        ))}
        {later.map(({ label, text }, n) => (
          <Fact key={`later ${String(n)}`} name={label} wide={(text ?? '').length > HALF}>
            {text === null || text === '' ? (
              <span {...stylex.props(styles.quiet)}>
                {(text === null ? m.bench_noFiles : m.claims_blank)()}
              </span>
            ) : (
              <Long text={text} lines={6} room={24} />
            )}
          </Fact>
        ))}
      </dl>
      {papers.map(({ id, n, of, added }) => (
        <PaperView
          key={id}
          id={id}
          n={n}
          numbered={papers.length > 1}
          of={of}
          added={added}
          same={claim.files.some((file) => file.id === id && file.same)}
        />
      ))}
    </>
  )
}

export function OtherClaim({
  claim: { entryId },
  name,
  repeat,
  comparing,
  onCompare,
  ...beside
}: {
  claim: OtherClaimDto
  name: string
  /** what somebody who read both says of the two */
  repeat: Repeat | undefined
  /** it stands beside the judged claim, line by line */
  comparing: boolean
  onCompare: (comparing: boolean) => void
  review: ReviewDto
  batchName: string
  worth: string
  papers: readonly Paper[]
  sharedFiles: ReadonlySet<string>
  /** opens a paper of the judged claim, by its number */
  onOwnPaper: (n: number) => void
}) {
  const { review, batchName } = beside
  const failures = useLoadFailure()
  const other = useOtherFiling(review.id, entryId)
  const filing = other.data?.claim
  return (
    <PieceFrame
      name={name}
      note={repeat !== undefined && isAgain(repeat) ? m.bench_again() : m.bench_others()}
      sheet={{ 'data-other-papers': '', 'data-testid': 'other-reader' }}
      tools={
        <Button
          variant="outline"
          size="sm"
          data-testid="other-compare"
          onClick={() => onCompare(!comparing)}
        >
          {(comparing ? m.bench_openOther : m.bench_compareBeside)()}
        </Button>
      }
    >
      <div {...stylex.props(styles.sheet)}>
        <AsyncSection
          pending={other.isPending && !other.isError}
          error={other.isError && filing === undefined ? failures.of(other.error) : null}
          retrying={other.isFetching}
          headingLevel={3}
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void other.refetch()}
          skeleton={<FiledOutline />}
        >
          {filing !== undefined && (
            <AttachmentScope
              files={filing.files}
              context={OtherClaimFiles.at({ instanceId: review.id, entryId })}
            >
              <Told claim={filing} repeat={repeat} />
              {comparing ? (
                <Compared
                  claim={filing}
                  repeat={repeat}
                  {...beside}
                  onPaper={(n) => {
                    onCompare(false)
                    // once it lies there to be gone to
                    setTimeout(() => showPaper(n, 'other-papers'), 60)
                  }}
                />
              ) : (
                <Whole claim={filing} batchName={batchName} />
              )}
            </AttachmentScope>
          )}
        </AsyncSection>
      </div>
    </PieceFrame>
  )
}

/** what to do where it turns out to be the same activity again */
export function SameAgain({ onRefuse }: { onRefuse: () => void }) {
  return (
    <div {...stylex.props(styles.twice)}>
      <span {...stylex.props(styles.twiceSays)}>{m.bench_ifSame()}</span>
      <Button
        variant="outline"
        data-testid="refuse-duplicate"
        onClick={onRefuse}
        className={stylex.props(styles.twiceKey).className}
      >
        {m.bench_ifSameRefuse()}
      </Button>
    </div>
  )
}
