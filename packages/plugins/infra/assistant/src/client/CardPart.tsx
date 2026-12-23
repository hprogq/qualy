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

const s = stylex.create({
  loading: { height: 64, borderRadius: 8, marginTop: 12 },
  loadingLine: { height: 18, borderRadius: 6, marginTop: 4 },
  words: { margin: 0, marginTop: 12, fontSize: 13, lineHeight: 1.6, color: t.mutedForeground },
  link: {
    padding: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    color: t.foreground,
    font: 'inherit',
    textDecoration: 'underline',
    textUnderlineOffset: 3,
    cursor: 'pointer',
  },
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
        <p {...stylex.props(s.words)}>
          {m.cardUnread()}{' '}
          {retry && (
            <button type="button" {...stylex.props(s.link)} onClick={retry}>
              {m.retry()}
            </button>
          )}
        </p>
      </Unread>
    )
  const loading = read && (
    <Unread tell={tell}>
      <Skeleton {...stylex.props(part === 'summary' ? s.loadingLine : s.loading)} />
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
