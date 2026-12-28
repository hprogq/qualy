import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'

const styles = stylex.create({
  reads: { width: '100%' },
  head: {
    display: 'flex',
    justifyContent: 'space-between',
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.surfaceMutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  track: {
    height: 4,
    marginBlockStart: 6,
    borderRadius: 2,
    overflow: 'hidden',
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 9%, transparent)`,
  },
  full: (share: number) => ({
    display: 'block',
    width: '100%',
    height: '100%',
    borderRadius: 2,
    backgroundColor: tokens.foreground,
    transformOrigin: 'left',
    transform: `scaleX(${String(share)})`,
    transitionProperty: 'transform',
    transitionDuration: '300ms',
  }),
})

function Bar({
  word,
  figure,
  share,
}: {
  readonly word: string
  readonly figure: string | null
  readonly share: number
}) {
  return (
    <div
      role="progressbar"
      aria-label={word}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(share * 100)}
      {...stylex.props(styles.reads)}
    >
      <div {...stylex.props(styles.head)}>
        <span>{word}</span>
        <span>{figure}</span>
      </div>
      <div {...stylex.props(styles.track)}>
        <span {...stylex.props(styles.full(share))} />
      </div>
    </div>
  )
}

/** how much of a file is there */
export const Uploads = ({ done }: { readonly done: number }) => (
  <Bar word={m.reads_uploading()} figure={m.reads_share({ share: done })} share={done} />
)

/** how far a file has been read, page by page; nobody knows how many until it is open */
export const Reads = ({ done, of }: { readonly done: number; readonly of: number | null }) => (
  <Bar
    word={m.reads_reading()}
    figure={of === null ? null : m.reads_pages({ done: Math.min(done + 1, of), of })}
    share={of === null || of === 0 ? 0 : done / of}
  />
)
