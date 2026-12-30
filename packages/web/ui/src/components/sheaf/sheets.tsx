import * as stylex from '@stylexjs/stylex'
import { useRef } from 'react'
import { useLight } from '../../hooks/use-light.ts'
import type { SheafShape } from './shape.ts'
import { BEHIND, sheetStyles } from './sheet-styles.ts'

// Several sheets of paper lying on one another, and nothing written on them: each
// is a little larger than the one before it, and the front one is where a page puts
// what it has to say (page.tsx).
//
// They are boxes, laid by lengths of the room there is. Whatever becomes of the
// window, the browser lays them again with everything else in it: there is no
// picture of them to be drawn anew, and none to be missing for a frame.

/** the sheets under a page: they shift a little as the pointer moves, and their lines are lit where it is */
export function Sheets({
  shape,
  waiting = false,
  still = false,
}: {
  readonly shape: SheafShape
  readonly waiting?: boolean
  /** a picture of them, which answers nobody */
  readonly still?: boolean
}) {
  const scene = useRef<HTMLDivElement>(null)
  useLight(scene, { waiting, still })
  const grows = shape === 'wide' && !still && sheetStyles.grows
  return (
    <div ref={scene} aria-hidden {...stylex.props(sheetStyles.scene)}>
      {BEHIND.map(({ key, at, tone, after }) => (
        <span key={key} {...stylex.props(sheetStyles.sheet, at, tone, grows, after)}>
          <span data-light-line={key} {...stylex.props(sheetStyles.line)} />
        </span>
      ))}
      {!still && (
        <span {...stylex.props(sheetStyles.light)}>
          {BEHIND.map(({ key, at }) => (
            <span key={key} {...stylex.props(sheetStyles.sheet, at)}>
              <span {...stylex.props(sheetStyles.line, sheetStyles.lit)} />
            </span>
          ))}
        </span>
      )}
      <span {...stylex.props(sheetStyles.front, grows)} />
    </div>
  )
}
