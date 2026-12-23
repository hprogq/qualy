import * as stylex from '@stylexjs/stylex'
import { CheckIcon, FunctionSquareIcon } from 'lucide-react'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import { UiSlot } from '@qualy/web-runtime'
import { changeActions } from '@qualy/ui-contract'
import * as m from '#messages'
import type { Work } from '../api.ts'
import type { Message } from './Timeline.tsx'
import { shared } from './shared.styles.ts'

const s = stylex.create({
  pill: { fontSize: 13, color: t.mutedForeground, paddingBlock: 5, marginTop: 12 },
})

export function Card({
  item,
  work,
  review,
}: {
  item: Message
  work: Work
  review: (id: string) => void
}) {
  const progress = work.progress.find((p) => p.messageId === item.id)
  // the reader's own word on it; a change made on its own was not decided by them
  const decided = item.status === 'applied' || item.status === 'declined' || item.status === 'stale'
  if (!progress?.object) return null
  return (
    <>
      <div {...stylex.props(shared.box)} data-testid="assistant-card">
        <div {...stylex.props(shared.row)}>
          <span {...stylex.props(shared.fx)}>
            <FunctionSquareIcon size={18} />
          </span>
          <span {...stylex.props(shared.grow, shared.label)}>{progress.object.name}</span>
          <span
            {...stylex.props(
              shared.badge,
              (!item.status || item.status === 'applied' || item.status === 'auto-applied') &&
                shared.green,
              item.status === 'pending' && shared.amber,
            )}
          >
            {item.status === 'auto-applied'
              ? m.updatedTo({ version: progress.object.version })
              : item.status === 'applied'
                ? m.revision({ version: progress.object.version })
                : item.status === 'declined'
                  ? m.declined()
                  : item.status === 'stale'
                    ? m.stale()
                    : item.status === 'expired'
                      ? m.expired()
                      : item.status === 'pending'
                        ? m.pending()
                        : m.created()}
          </span>
        </div>
        <UiSlot
          waitForFirstPaint
          token={changeActions}
          context={{
            object: progress.object,
            artifact: item.artifact,
            status: item.status,
            review: () => review(item.id),
          }}
        />
      </div>
      {decided && (
        <div data-testid="assistant-decision" {...stylex.props(shared.row, shared.bubble, s.pill)}>
          {item.status === 'applied' && <CheckIcon size={14} {...stylex.props(shared.success)} />}
          {item.status === 'applied'
            ? m.applied()
            : item.status === 'stale'
              ? m.askedRedo()
              : m.declined()}
        </div>
      )}
    </>
  )
}
