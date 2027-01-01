import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { GripVerticalIcon, PencilIcon, Trash2Icon } from 'lucide-react'
import { ConfirmDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { useReorder } from '@qualy/ui/use-reorder'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '@qualy/web-runtime/when'
import { Tag } from '../kit/Tag.tsx'
import { kindWords } from './point-words.ts'
import { PointForm } from './PointForm.tsx'
import { type Point, type PointList, type PointWish, usePointSaving } from './use-points.ts'
import * as m from '#messages'

const styles = stylex.create({
  list: { margin: 0, padding: 0, listStyle: 'none' },
  row: {
    position: 'relative',
    display: 'grid',
    gridTemplateColumns: {
      default: '18px minmax(0, 1fr) 68px 150px 60px',
      [breakpoints.phone]: 'minmax(0, 1fr) 80px',
    },
    columnGap: { default: 14, [breakpoints.phone]: 6 },
    alignItems: 'start',
    paddingBlock: 11,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
  },
  /** in a narrow column who wrote it is left out */
  narrow: {
    gridTemplateColumns: {
      default: '18px minmax(0, 1fr) auto 60px',
      [breakpoints.phone]: 'minmax(0, 1fr) 80px',
    },
    columnGap: { default: 8, [breakpoints.phone]: 6 },
    paddingBlock: 7,
  },
  fixed: {
    gridTemplateColumns: {
      default: 'minmax(0, 1fr) 68px 150px',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
  },
  fixedNarrow: { gridTemplateColumns: 'minmax(0, 1fr) auto' },
  lifted: { opacity: 0.5 },
  before: { boxShadow: `inset 0 2px 0 0 ${tokens.foreground}` },
  after: { boxShadow: `inset 0 -2px 0 0 ${tokens.foreground}` },
  grip: {
    display: { default: 'grid', [breakpoints.phone]: 'none' },
    width: 18,
    height: 22,
    placeItems: 'center',
    marginInlineStart: -5,
    padding: 0,
    borderWidth: 0,
    borderRadius: 5,
    color: {
      default: `color-mix(in oklab, ${tokens.foreground} 34%, transparent)`,
      ':hover': tokens.surfaceMutedForeground,
    },
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'grab',
  },
  glyph: { width: 15, height: 15 },
  text: { margin: 0, overflowWrap: 'anywhere', textWrap: 'var(--q-tidy-wrap)' },
  column: { display: { default: 'block', [breakpoints.phone]: 'none' } },
  who: {
    display: { default: 'flex', [breakpoints.phone]: 'none' },
    gap: 12,
    fontSize: 13,
    color: tokens.mutedForeground,
    whiteSpace: 'nowrap',
    fontVariantNumeric: 'tabular-nums',
  },
  cut: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' },
  under: {
    display: { default: 'none', [breakpoints.phone]: 'flex' },
    alignItems: 'center',
    gap: 10,
    marginBlockStart: 5,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
  tools: { display: 'flex', justifyContent: 'flex-end', marginBlock: -4 },
  tool: {
    width: { default: 30, [breakpoints.phone]: 40 },
    height: { default: 30, [breakpoints.phone]: 40 },
    color: tokens.mutedForeground,
  },
})

const wishOf = ({ id, kind, text }: Point): PointWish => ({ id, kind, text })

/**
 * The points of a list, in the order in which they are gone by, each changed
 * and taken away where it stands.
 */
export function PointRows({
  batchId,
  itemId,
  list,
  editable,
  narrow = false,
  adding = false,
  onAdded,
}: {
  readonly batchId: string
  /** null for the points of the whole round */
  readonly itemId: string | null
  readonly list: PointList
  readonly editable: boolean
  /** they stand in a column, and not on a sheet of their own */
  readonly narrow?: boolean
  /** a new one is being written */
  readonly adding?: boolean
  readonly onAdded?: () => void
}): ReactNode {
  const when = useWhen()
  const [open, setOpen] = useState<string | null>(null)
  const [leaving, setLeaving] = useState<Point | null>(null)
  const saving = usePointSaving(batchId, itemId, list)
  const { points } = list
  const put = (wishes: readonly PointWish[], done: () => void = () => {}) =>
    saving.mutate(wishes, { onSuccess: done })
  const move = useReorder(points.length, (from, to) => {
    const next = points.map(wishOf)
    const [one] = next.splice(from, 1)
    next.splice(to, 0, one!)
    put(next)
  })
  return (
    <>
      {adding && (
        <PointForm
          act={m.point_add()}
          busy={saving.isPending}
          wide={!narrow}
          onSave={(point) => put([point, ...points.map(wishOf)], onAdded)}
          onClose={() => onAdded?.()}
        />
      )}
      <ul {...stylex.props(styles.list)}>
        {points.map((point, at) =>
          point.id === open ? (
            <li key={point.id}>
              <PointForm
                point={wishOf(point)}
                act={m.common_save()}
                busy={saving.isPending}
                wide={!narrow}
                onSave={(changed) =>
                  put(
                    points.map((one) => (one.id === point.id ? changed : wishOf(one))),
                    () => setOpen(null),
                  )
                }
                onClose={() => setOpen(null)}
              />
            </li>
          ) : (
            <li
              key={point.id}
              data-testid="review-point"
              {...(editable ? move.row(at) : {})}
              {...stylex.props(
                styles.row,
                narrow && styles.narrow,
                !editable && (narrow ? styles.fixedNarrow : styles.fixed),
                move.lifted(at) && styles.lifted,
                move.edge(at) === 'before' && styles.before,
                move.edge(at) === 'after' && styles.after,
              )}
            >
              {editable && (
                <button
                  type="button"
                  aria-label={m.point_move({ number: at + 1 })}
                  title={m.point_moveHint()}
                  disabled={saving.isPending}
                  {...move.handle(at)}
                  {...stylex.props(styles.grip)}
                >
                  <GripVerticalIcon aria-hidden {...stylex.props(styles.glyph)} />
                </button>
              )}
              <div>
                <p {...stylex.props(styles.text)}>{point.text}</p>
                <span {...stylex.props(styles.under)}>
                  <Tag>{kindWords(point.kind)}</Tag>
                  {!narrow && point.changedBy}
                </span>
              </div>
              <span {...stylex.props(styles.column)}>
                <Tag>{kindWords(point.kind)}</Tag>
              </span>
              {!narrow && (
                <span {...stylex.props(styles.who)}>
                  <span {...stylex.props(styles.cut)}>{point.changedBy}</span>
                  <span>{when.day(Date.parse(point.changedAt))}</span>
                </span>
              )}
              {editable && (
                <span {...stylex.props(styles.tools)}>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={m.point_change({ number: at + 1 })}
                    title={m.point_changeHint()}
                    onClick={() => setOpen(point.id)}
                    className={stylex.props(styles.tool).className}
                  >
                    <PencilIcon className={stylex.props(styles.glyph).className} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={m.point_remove({ number: at + 1 })}
                    title={m.point_removeHint()}
                    onClick={() => setLeaving(point)}
                    className={stylex.props(styles.tool).className}
                  >
                    <Trash2Icon className={stylex.props(styles.glyph).className} />
                  </Button>
                </span>
              )}
            </li>
          ),
        )}
      </ul>
      <ConfirmDialog
        open={leaving !== null}
        tone="destructive"
        title={m.point_removeTitle()}
        description={leaving?.text ?? ''}
        confirmLabel={m.point_removeHint()}
        cancelLabel={m.common_cancel()}
        pending={saving.isPending}
        onCancel={() => setLeaving(null)}
        onConfirm={() =>
          put(points.filter(({ id }) => id !== leaving?.id).map(wishOf), () => setLeaving(null))
        }
      />
    </>
  )
}
