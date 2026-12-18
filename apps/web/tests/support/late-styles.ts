import * as stylex from '@stylexjs/stylex'

// Imported once, and late, by the StyleX probe: its rules are new to the
// sheet the moment the browser asks for it. Nothing else may import it.
const styles = stylex.create({
  probe: { color: '#0c1723', outlineOffset: '13px' },
})

export const lateClassName = stylex.props(styles.probe).className ?? ''
