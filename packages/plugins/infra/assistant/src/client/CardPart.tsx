import {
  Suspense,
  useLayoutEffect,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react'
import * as stylex from '@stylexjs/stylex'
import { Skeleton } from '@qualy/ui/skeleton'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import { assistantCards, type AssistantCardContext } from '@qualy/ui-contract'
import { PluginSurface, useHydrating } from '@qualy/web-runtime'
import * as m from '#messages'
import type { ChangeEntry, LineEntry } from '../view.ts'
import { cardOf } from './card-context.ts'
import { shared } from './shared.styles.ts'

const s = stylex.create({
  bones: {
    display: 'grid',
    gap: 11,
    paddingBlock: 14,
    paddingInline: 15,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: t.divider,
  },
  words: {
    display: 'flex',
    alignItems: 'baseline',
    gap: 9,
    margin: 0,
    paddingBlock: 11,
    paddingInline: 15,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: t.divider,
  },
  line: { margin: 0 },
  again: { marginInlineStart: 'auto', flexShrink: 0 },
})

/** how many parts of a card nobody can read, for whoever draws them to say so */
export type Tell = Dispatch<SetStateAction<number>>

/** stands where something should be, for as long as nobody can read it */
function Unread({ tell, children }: { tell: Tell; children?: ReactNode }) {
  useLayoutEffect(() => {
    tell((parts) => parts + 1)
    return () => tell((parts) => parts - 1)
  }, [tell])
  return children
}

/**
 * What the change comes to for one thing and what can be done with it, in the
 * words and shapes of whoever declared it. Keys that do not come up are not
 * missed: the rest says so already.
 */
export function CardPart({
  part,
  entry,
  line,
  reviewing = false,
  onReview = null,
  tell,
}: {
  part: AssistantCardContext['part']
  entry: ChangeEntry
  line: LineEntry
  reviewing?: boolean
  onReview?: (() => void) | null
  tell: Tell
}) {
  // There with the first frame, it is waited for, as the rest of the frame
  // is. A card that arrives later holds its own place until it can be read.
  const hydrating = useHydrating()
  const [first] = useState(hydrating)
  if (!entry.component) return null
  const read = part !== 'keys'
  const missing = (retry?: () => void) =>
    read && (
      <Unread tell={tell}>
        <p {...stylex.props(part === 'summary' ? s.line : s.words, shared.due)}>
          {m.cardUnread()}
          {retry && (
            <button type="button" {...stylex.props(shared.link, s.again)} onClick={retry}>
              {m.retry()}
            </button>
          )}
        </p>
      </Unread>
    )
  const loading = read && (
    <Unread tell={tell}>
      {part === 'summary' ? (
        <Skeleton height={13} width="70%" radius={4} />
      ) : (
        <div {...stylex.props(s.bones)}>
          <Skeleton height={14} width="62%" radius={4} />
          <Skeleton height={14} width="84%" radius={4} />
        </div>
      )}
    </Unread>
  )
  const drawn = (
    <PluginSurface
      surface={{ kind: 'slot', slot: assistantCards.key, id: entry.component }}
      props={{ context: { ...cardOf(entry, line), part, reviewing, review: onReview } }}
      waitForFirstPaint
      loading={loading}
      fallback={missing}
      missing={missing()}
    />
  )
  return first ? drawn : <Suspense fallback={loading}>{drawn}</Suspense>
}
