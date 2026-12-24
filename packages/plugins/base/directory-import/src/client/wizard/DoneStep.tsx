import * as stylex from '@stylexjs/stylex'
import { CheckIcon, InfoIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import type { Done } from './model.ts'
import { wizardStyles } from './styles.ts'
import type { ImportErrand } from './use-import.ts'

const styles = stylex.create({
  // ---- step 5: the record it became ------------------------------------
  crown: {
    display: 'flex',
    flexShrink: 0,
    alignItems: { default: 'flex-start', [breakpoints.phone]: 'center' },
    flexDirection: { default: 'row', [breakpoints.phone]: 'column' },
    gap: 12,
    paddingBlock: { default: 0, [breakpoints.phone]: 16 },
  },
  seal: {
    display: 'inline-flex',
    width: { default: 34, [breakpoints.phone]: 52 },
    height: { default: 34, [breakpoints.phone]: 52 },
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: '9999px',
    boxShadow: `inset 0 0 0 1.5px ${tokens.border}`,
    color: tokens.foreground,
  },
  crownWords: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    alignItems: { default: 'flex-start', [breakpoints.phone]: 'center' },
    gap: 4,
    textAlign: { default: 'start', [breakpoints.phone]: 'center' },
  },
  crownTitle: { fontSize: { default: 17, [breakpoints.phone]: 19 }, fontWeight: 600 },
  crownLine: {
    fontSize: 13,
    lineHeight: 1.55,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
  factLine: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    minHeight: 46,
    paddingInline: 14,
    borderBottomWidth: { default: 1, ':last-child': 0 },
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    fontSize: 13,
  },
  factLabel: { flexShrink: 0, color: tokens.mutedForeground },
  factValue: {
    minWidth: 0,
    marginLeft: 'auto',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontVariantNumeric: 'tabular-nums',
  },
  aside: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: 10,
    paddingInline: 14,
    paddingBlock: 12,
    borderRadius: 12,
    backgroundColor: tokens.surfaceInset,
    fontSize: 12.5,
    lineHeight: 1.55,
    color: tokens.surfaceMutedForeground,
  },
  asideMark: { flexShrink: 0, marginTop: 2, color: tokens.mutedForeground },
  ways: { display: 'flex', flexWrap: 'wrap', gap: 10 },
})

/** what was made of the file, and where to go from here */
export function DoneStep({
  errand,
  done,
  phone,
  onOpenRecord,
}: {
  errand: ImportErrand
  done: Done
  phone: boolean
  onOpenRecord: (importId: string) => void
}) {
  const { uploaded, userTypes, userTypeId, anchorLabel, levels, typeName, restart } = errand
  return (
    <div {...stylex.props(wizardStyles.stack)} data-testid="import-done">
      <div {...stylex.props(styles.crown)}>
        <span aria-hidden {...stylex.props(styles.seal)}>
          <CheckIcon size={phone ? 24 : 17} />
        </span>
        <span {...stylex.props(styles.crownWords)}>
          <span {...stylex.props(styles.crownTitle)}>{m.done_title()}</span>
          <span {...stylex.props(styles.crownLine)}>
            {m.done_summary({ users: done.createdUsers, nodes: done.createdNodes })}
          </span>
          {done.existingUsers > 0 && (
            <span {...stylex.props(styles.crownLine)}>
              {m.done_existing({ count: done.existingUsers })}
            </span>
          )}
        </span>
      </div>
      <div {...stylex.props(wizardStyles.card)}>
        <div {...stylex.props(styles.factLine)}>
          <span {...stylex.props(styles.factLabel)}>{m.record_file()}</span>
          <span {...stylex.props(styles.factValue)}>{uploaded?.filename ?? ''}</span>
        </div>
        <div {...stylex.props(styles.factLine)}>
          <span {...stylex.props(styles.factLabel)}>{m.record_type()}</span>
          <span {...stylex.props(styles.factValue)}>
            {userTypes.find((type) => type.id === userTypeId)?.name ?? ''}
          </span>
        </div>
        <div {...stylex.props(styles.factLine)}>
          <span {...stylex.props(styles.factLabel)}>{m.preview_chain()}</span>
          <span {...stylex.props(styles.factValue)}>
            {[anchorLabel, ...levels.map((level) => typeName(level.orgTypeId))].join(' / ')}
          </span>
        </div>
      </div>
      <div {...stylex.props(styles.aside)}>
        <InfoIcon size={15} aria-hidden {...stylex.props(styles.asideMark)} />
        <span>{m.done_kept()}</span>
      </div>
      {/* A pointer has room for the two places to go next beside each
                other; a thumb finds them in the foot, where its own hand is. */}
      {!phone && (
        <div {...stylex.props(styles.ways)}>
          <Button onClick={() => onOpenRecord(done.importId)}>{m.done_openRecord()}</Button>
          <Button variant="outline" onClick={restart}>
            {m.done_another()}
          </Button>
        </div>
      )}
    </div>
  )
}
