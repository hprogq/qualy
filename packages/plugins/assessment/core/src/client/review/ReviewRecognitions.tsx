import { useState, type ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon } from 'lucide-react'
import { useLocale } from '@qualy/web-i18n'
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '@qualy/ui/dialog'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { recognitionRows } from '../entry/recognition-values.ts'
import { sourceLabelOf } from '../entry/source.ts'
import { useEntryHistory, timeLabel } from './model.ts'
import { useBatchZone } from '../batch/zone.ts'
import * as m from '#messages'

// What the claim was determined as before, one line each.
//
// A determination is a dozen values, and opened in the column it pushed the
// round's own record off the screen. Which round, by whom and when is enough
// to choose the one worth reading; its values open over the page, in the
// same panel a sibling claim is read in, and the column keeps its length.

const styles = stylex.create({
  history: { display: 'flex', flexDirection: 'column', gap: 4 },
  head: { display: 'flex', alignItems: 'baseline', gap: 8 },
  title: { margin: 0, fontSize: 12, fontWeight: 600, color: tokens.mutedForeground },
  spacer: { flexGrow: 1, flexShrink: 1, flexBasis: '0%' },
  quiet: { margin: 0, fontSize: 12, color: tokens.mutedForeground },
  list: { display: 'flex', flexDirection: 'column' },
  line: {
    marginInline: -6,
    display: 'flex',
    width: 'calc(100% + 12px)',
    minWidth: 0,
    alignItems: 'center',
    gap: 8,
    borderRadius: tokens.radiusMd,
    paddingInline: 6,
    paddingBlock: 4,
    textAlign: 'left',
    fontSize: 14,
    cursor: 'pointer',
    transitionProperty: 'background-color',
    backgroundColor: {
      default: null,
      ':hover': `color-mix(in oklab, ${tokens.surfaceMuted} 60%, transparent)`,
    },
  },
  // under another line's title rather than in a list of its own
  lineQuiet: {
    marginInline: -6,
    width: 'auto',
    alignSelf: 'flex-start',
    gap: 2,
    fontSize: 12,
    color: tokens.mutedForeground,
  },
  chevron: { width: 12, height: 12, flexShrink: 0, color: tokens.mutedForeground },
  roundNo: { flexShrink: 0, fontSize: 12, color: tokens.mutedForeground },
  source: { flexShrink: 0 },
  actor: {
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 12,
    color: tokens.mutedForeground,
  },
  when: {
    flexShrink: 0,
    fontSize: 12,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  sheetTitle: {
    display: 'flex',
    alignItems: 'baseline',
    gap: 8,
    fontSize: 14,
    lineHeight: '1.25rem',
  },
  sheetStanding: { fontSize: 12, fontWeight: 400, color: tokens.mutedForeground },
  sheetSub: { fontSize: 12, color: tokens.mutedForeground, fontVariantNumeric: 'tabular-nums' },
  fieldList: { display: 'flex', flexDirection: 'column', gap: 16, margin: 0 },
  fieldRow: { display: 'flex', flexDirection: 'column', gap: 6 },
  fieldName: { minWidth: 0, overflowWrap: 'anywhere', fontSize: 14, color: tokens.mutedForeground },
  fieldValue: { margin: 0, minWidth: 0, fontSize: 14, lineHeight: 1.625, overflowWrap: 'anywhere' },
  note: { margin: 0, fontSize: 14, lineHeight: 1.625, color: tokens.mutedForeground },
})

/** a set of named values to be read whole, and what to head them with */
export interface ValueSheet {
  readonly title: string
  /** said beside the title, in grey: which round, which version */
  readonly standing?: string | undefined
  /** who and when, under the title */
  readonly sub?: string | undefined
  readonly rows: readonly { readonly id: string; readonly label: string; readonly text: string }[]
  /** words written beside the values, when there are any */
  readonly note?: { readonly label: string; readonly text: string } | null | undefined
}

/**
 * One line that opens a set of values over the page.
 *
 * The line carries what tells one set from another; the values themselves
 * are read in a panel, so opening one never moves anything in the column.
 */
export function ValuesLine({
  head,
  sheet,
  quiet = false,
  testId,
}: {
  head: ReactNode
  sheet: ValueSheet
  quiet?: boolean
  testId?: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        data-testid={testId}
        onClick={() => setOpen(true)}
        {...stylex.props(styles.line, quiet && styles.lineQuiet)}
      >
        {head}
        <ChevronRightIcon aria-hidden className={stylex.props(styles.chevron).className} />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="36rem" data-testid="values-sheet">
          <DialogHeader>
            <DialogTitle className={stylex.props(styles.sheetTitle).className}>
              {sheet.title}
              {sheet.standing !== undefined && (
                <span {...stylex.props(styles.sheetStanding)}>{sheet.standing}</span>
              )}
            </DialogTitle>
            {sheet.sub !== undefined && <p {...stylex.props(styles.sheetSub)}>{sheet.sub}</p>}
          </DialogHeader>
          <DialogBody>
            {sheet.rows.length === 0 && (sheet.note ?? null) === null ? (
              <p {...stylex.props(styles.note)}>{m.recognition_noValues()}</p>
            ) : (
              <dl {...stylex.props(styles.fieldList)}>
                {sheet.rows.map((row) => (
                  <div key={row.id} {...stylex.props(styles.fieldRow)}>
                    <dt {...stylex.props(styles.fieldName)}>{row.label}</dt>
                    <dd {...stylex.props(styles.fieldValue)}>{row.text}</dd>
                  </div>
                ))}
                {sheet.note != null && (
                  <div {...stylex.props(styles.fieldRow)}>
                    <dt {...stylex.props(styles.fieldName)}>{sheet.note.label}</dt>
                    <dd {...stylex.props(styles.fieldValue)}>{sheet.note.text}</dd>
                  </div>
                )}
              </dl>
            )}
          </DialogBody>
        </DialogContent>
      </Dialog>
    </>
  )
}

export function ReviewRecognitions({
  entryId,
  currentRound,
}: {
  entryId: string
  currentRound: string
}) {
  const history = useEntryHistory(entryId, true)
  const locale = useLocale()
  const zone = useBatchZone()
  const previous = (history.data?.recognitions ?? []).filter(
    (one) => one.reviewInstanceId !== currentRound,
  )
  if (previous.length === 0) return null
  const roundNoOf = new Map((history.data?.rounds ?? []).map((round) => [round.id, round.roundNo]))
  return (
    <section {...stylex.props(styles.history)} data-testid="prior-recognitions">
      <div {...stylex.props(styles.head)}>
        <h4 {...stylex.props(styles.title)}>{m.recognition_prior()}</h4>
        <span {...stylex.props(styles.spacer)} />
        <p {...stylex.props(styles.quiet)}>
          {m.recognition_priorCount({ count: previous.length })}
        </p>
      </div>
      <div {...stylex.props(styles.list)}>
        {previous.toReversed().map((one) => {
          const roundNo =
            one.reviewInstanceId === null ? undefined : roundNoOf.get(one.reviewInstanceId)
          const round = roundNo === undefined ? undefined : m.review_stateRound({ round: roundNo })
          const when = timeLabel(one.createdAt, locale, zone)
          const source = sourceLabelOf(one.source)()
          return (
            <ValuesLine
              key={one.id}
              testId="prior-recognition"
              sheet={{
                title: source,
                standing: round,
                sub: one.actorName === null ? when : `${when}　${one.actorName}`,
                rows: recognitionRows(one, locale),
              }}
              head={
                <>
                  {round !== undefined && <span {...stylex.props(styles.roundNo)}>{round}</span>}
                  <span {...stylex.props(styles.source)}>{source}</span>
                  <span {...stylex.props(styles.actor)}>{one.actorName ?? ''}</span>
                  <span {...stylex.props(styles.when)}>{when}</span>
                </>
              }
            />
          )
        })}
      </div>
    </section>
  )
}
