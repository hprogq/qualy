'use client'

import { type ReactNode, useEffect, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'

import { tokens } from '../theme/tokens.stylex.ts'

// Files let go anywhere over a page that takes them.
//
// A browser opens a file that is let go over a page in its place, and whatever
// was on the page is gone. So the page takes it wherever it falls, and says
// over its own sheet what will come of letting go, before anybody does.

const REDUCE = '@media (prefers-reduced-motion: reduce)'
const appear = stylex.keyframes({ from: { opacity: 0 } })
const gather = stylex.keyframes({ from: { transform: 'none' } })

const styles = stylex.create({
  place: {
    position: 'relative',
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    flexDirection: 'column',
  },
  over: {
    position: 'absolute',
    inset: 9,
    // over the head of the sheet and the bar at its foot
    zIndex: 6,
    display: 'flex',
    boxSizing: 'border-box',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    // a little over the middle, which is where the middle seems to be
    paddingBlockEnd: '12%',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: `color-mix(in oklab, ${tokens.foreground} 55%, transparent)`,
    borderRadius: 12,
    backgroundColor: `color-mix(in oklab, ${tokens.background} 90%, transparent)`,
    // what is under the hand is still the page: nothing here takes the files from it
    pointerEvents: 'none',
    animationName: { default: appear, [REDUCE]: 'none' },
    animationDuration: '120ms',
  },
  words: {
    margin: 0,
    marginBlockStart: 18,
    fontSize: 20,
    lineHeight: '30px',
    fontWeight: 600,
    letterSpacing: '-0.01em',
  },
  stack: { position: 'relative', display: 'block', width: 78, height: 92 },
  sheet: {
    position: 'absolute',
    inset: 0,
    borderRadius: 7,
    backgroundColor: tokens.surface,
    boxShadow: `0 0 0 1px ${tokens.border}, 0 10px 22px -10px rgb(0 0 0 / 0.35)`,
    animationDuration: '180ms',
    animationTimingFunction: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
  },
  left: {
    transform: 'translate(-9px, 3px) rotate(-10deg)',
    animationName: { default: gather, [REDUCE]: 'none' },
  },
  right: {
    transform: 'translate(8px, 1px) rotate(6deg)',
    animationName: { default: gather, [REDUCE]: 'none' },
  },
  front: {
    display: 'grid',
    alignContent: 'start',
    gap: 6,
    paddingBlock: 17,
    paddingInline: 12,
  },
  line: {
    height: 3.5,
    borderRadius: 2,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 12%, transparent)`,
  },
  first: {
    width: '60%',
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 38%, transparent)`,
  },
  short: { width: '78%' },
  many: {
    position: 'absolute',
    insetBlockStart: -10,
    insetInlineEnd: -12,
    display: 'grid',
    boxSizing: 'border-box',
    minWidth: 24,
    height: 24,
    placeItems: 'center',
    paddingInline: 7,
    borderRadius: 12,
    fontSize: 13,
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.surface,
    backgroundColor: tokens.foreground,
  },
})

/** nothing has been heard of them for so long: they went out over an edge that did not say so */
const SILENT = 900

const bringsFiles = (event: DragEvent): boolean =>
  event.dataTransfer?.types.includes('Files') === true

/** how many files are held over the page, and null while there are none; 0 where the browser does not say */
const useFilesOver = (
  enabled: boolean,
  onFiles: (files: readonly File[]) => void,
): number | null => {
  const [over, setOver] = useState<number | null>(null)
  const take = useRef(onFiles)
  take.current = onFiles
  useEffect(() => {
    if (!enabled) return
    let silence: ReturnType<typeof setTimeout> | undefined
    const gone = () => {
      clearTimeout(silence)
      setOver(null)
    }
    const held = (event: DragEvent) => {
      if (!bringsFiles(event)) return
      // without this the page is not somewhere they may be let go
      event.preventDefault()
      event.dataTransfer!.dropEffect = 'copy'
      setOver(event.dataTransfer!.items.length)
      clearTimeout(silence)
      silence = setTimeout(gone, SILENT)
    }
    const left = (event: DragEvent) => {
      // from one part of the page to another is not out of it
      if (bringsFiles(event) && event.relatedTarget === null) gone()
    }
    const dropped = (event: DragEvent) => {
      if (!bringsFiles(event)) return
      gone()
      // a part of the page with a place for them of its own has taken them
      if (event.defaultPrevented) return
      event.preventDefault()
      const files = [...event.dataTransfer!.files]
      if (files.length > 0) take.current(files)
    }
    window.addEventListener('dragenter', held)
    window.addEventListener('dragover', held)
    window.addEventListener('dragleave', left)
    window.addEventListener('drop', dropped)
    return () => {
      window.removeEventListener('dragenter', held)
      window.removeEventListener('dragover', held)
      window.removeEventListener('dragleave', left)
      window.removeEventListener('drop', dropped)
      gone()
    }
  }, [enabled])
  return over
}

/** a few sheets on their way in, and how many they are */
function Stack({ many }: { many: number }) {
  return (
    <span aria-hidden {...stylex.props(styles.stack)}>
      {many !== 1 && (
        <>
          <span {...stylex.props(styles.sheet, styles.left)} />
          <span {...stylex.props(styles.sheet, styles.right)} />
        </>
      )}
      <span {...stylex.props(styles.sheet, styles.front)}>
        <span {...stylex.props(styles.line, styles.first)} />
        <span {...stylex.props(styles.line)} />
        <span {...stylex.props(styles.line)} />
        <span {...stylex.props(styles.line, styles.short)} />
      </span>
      {many > 1 && <span {...stylex.props(styles.many)}>{many}</span>}
    </span>
  )
}

/** a sheet that takes files, wherever on its page they are let go */
export function DropOver({
  disabled = false,
  says,
  onFiles,
  children,
}: {
  /** nothing may be brought in, or a window over the page asks for files itself */
  disabled?: boolean
  /** what comes of letting them go; 0 where nobody can tell how many they are */
  says: (many: number) => string
  onFiles: (files: readonly File[]) => void
  children: ReactNode
}) {
  const over = useFilesOver(!disabled, onFiles)
  return (
    <div {...stylex.props(styles.place)}>
      {children}
      {over !== null && (
        <div role="status" data-testid="drop-over" {...stylex.props(styles.over)}>
          <Stack many={over} />
          <p {...stylex.props(styles.words)}>{says(over)}</p>
        </div>
      )}
    </div>
  )
}
