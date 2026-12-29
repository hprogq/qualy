import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { type Box, ratioOf } from './paper-places.ts'
import * as m from '#messages'

// One page of a file as it was handed in, with places on it marked, and a
// part of one alone, enlarged.

export type Tone = 'here' | 'due' | 'later' | 'quiet' | 'mark' | 'left'
export interface Mark {
  readonly at: Box
  readonly tone?: Tone
}

// The page is paper, light whatever the reader's scheme is, and so is what is
// drawn on it.
const styles = stylex.create({
  sheet: {
    position: 'relative',
    display: 'block',
    width: '100%',
    borderRadius: 2,
    backgroundColor: '#ffffff',
    boxShadow: '0 0 0 1px rgb(0 0 0 / 0.08), 0 8px 22px -10px rgb(0 0 0 / 0.28)',
  },
  shaped: (ratio: number) => ({ aspectRatio: String(ratio) }),
  picture: { position: 'absolute', inset: 0, display: 'block', width: '100%', height: '100%' },
  coming: { opacity: 0 },
  mark: (l: number, t: number, w: number, h: number) => ({
    position: 'absolute',
    boxSizing: 'border-box',
    left: `${String(l / 10)}%`,
    top: `${String(t / 10)}%`,
    width: `${String(w / 10)}%`,
    height: `${String(h / 10)}%`,
    borderRadius: 3,
    pointerEvents: 'none',
  }),
  here: { backgroundColor: 'rgb(241 208 120 / 0.34)', mixBlendMode: 'multiply' },
  due: { backgroundColor: 'rgb(245 166 35 / 0.16)', boxShadow: 'inset 0 0 0 1.5px #d9860b' },
  later: { boxShadow: 'inset 0 0 0 1px rgb(217 134 11 / 0.55)' },
  quiet: {
    backgroundColor: 'rgb(111 109 105 / 0.08)',
    boxShadow: 'inset 0 0 0 1px rgb(111 109 105 / 0.75)',
  },
  litUp: { backgroundColor: 'rgb(250 204 21 / 0.42)' },
  // what was left out is under a veil of its own paper
  left: { borderRadius: 0, backgroundColor: 'rgb(255 255 255 / 0.66)' },
  strip: {
    position: 'relative',
    display: 'block',
    width: '100%',
    overflow: 'hidden',
    borderRadius: tokens.radiusMd,
    backgroundColor: '#ffffff',
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
  },
  // the whole page, so large and so far to the side that only the part is in sight
  part: (across: number, left: number, top: number) => ({
    position: 'absolute',
    display: 'block',
    width: `${String(across)}%`,
    maxWidth: 'none',
    left: `${String(left)}%`,
    top: `${String(top)}%`,
  }),
})

const TONES = {
  here: styles.here,
  due: styles.due,
  later: styles.later,
  quiet: styles.quiet,
  mark: styles.litUp,
  left: styles.left,
} as const

export function PaperPage({
  number,
  width,
  height,
  src,
  marks = [],
  children,
}: {
  readonly number: number
  readonly width: number | null
  readonly height: number | null
  /** null for one that was not drawn yet */
  readonly src: string | null
  readonly marks?: readonly Mark[]
  readonly children?: ReactNode
}) {
  const [there, setThere] = useState(false)
  return (
    <div
      data-page-no={number}
      {...stylex.props(styles.sheet, styles.shaped(ratioOf({ width, height })))}
    >
      {src !== null && (
        <img
          alt={m.page_name({ page: number })}
          src={src}
          loading="lazy"
          decoding="async"
          ref={(image) => {
            if (image?.complete === true) setThere(true)
          }}
          onLoad={() => setThere(true)}
          {...stylex.props(styles.picture, !there && styles.coming)}
        />
      )}
      {marks.map(({ at: [l, t, r, b], tone = 'here' }, n) => (
        <span
          key={n}
          data-mark={tone}
          // there is nothing to be marked before there is a page
          {...stylex.props(styles.mark(l, t, r - l, b - t), TONES[tone], !there && styles.coming)}
        />
      ))}
      {children}
    </div>
  )
}

/** a part of a page alone, as wide as there is room */
export function PaperPart({
  src,
  at: [l, t, r, b],
  ratio,
  marks = [],
}: {
  readonly src: string
  readonly at: Box
  /** of the page: how wide it is for how high */
  readonly ratio: number
  readonly marks?: readonly Mark[]
}) {
  const [across, down] = [Math.max(1, r - l), Math.max(1, b - t)]
  return (
    <span {...stylex.props(styles.strip, styles.shaped((across * ratio) / down))}>
      <img
        alt=""
        src={src}
        decoding="async"
        {...stylex.props(
          styles.part((1000 / across) * 100, (-l / across) * 100, (-t / down) * 100),
        )}
      />
      {marks.map(({ at: [ml, mt, mr, mb], tone = 'here' }, n) => (
        <span
          key={n}
          {...stylex.props(
            styles.mark(
              ((ml - l) / across) * 1000,
              ((mt - t) / down) * 1000,
              ((mr - ml) / across) * 1000,
              ((mb - mt) / down) * 1000,
            ),
            TONES[tone],
          )}
        />
      ))}
    </span>
  )
}
