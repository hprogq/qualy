import * as stylex from '@stylexjs/stylex'

const styles = stylex.create({
  at: (delay: string) => ({ '--bone-at': delay }),
})

/** the turn a part of an outline breathes in: the further down, the later */
export const waveAt = (at: number): stylex.StyleXStyles =>
  // a property of its own has no place among the styles the type knows
  styles.at(`${String(at * 80)}ms`) as unknown as stylex.StyleXStyles
