import * as stylex from '@stylexjs/stylex'
import { Bone, Outline, Wave } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// What stands in a drawer before it is here: what was filed, line by line,
// what happened to it, and how somebody's total is made up. Each is only a
// part of the drawer, whose name and ways out are there from the start.

const styles = stylex.create({
  // ---- what was filed: a name, and what was said under it ----
  line: {
    display: 'flex',
    boxSizing: 'border-box',
    minHeight: 45,
    alignItems: 'center',
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  name: { display: 'flex', width: { default: 148, [breakpoints.phone]: 108 }, flexShrink: 0 },
  value: { display: 'flex', minWidth: 0, flexGrow: 1 },
  file: { minHeight: 69 },
  // ---- what happened ----
  step: { display: 'flex', gap: 14, minHeight: 44 },
  told: { display: 'flex', minWidth: 0, flexGrow: 1, flexDirection: 'column', gap: 8 },
  toldLine: { display: 'flex', height: 20, alignItems: 'center', gap: 12 },
  // ---- how a total is made up ----
  part: {
    display: 'flex',
    flexDirection: 'column',
    paddingBlock: 12,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  row: { display: 'flex', height: 36, alignItems: 'center', gap: 16 },
  deep: { paddingInlineStart: 20 },
})

const NAMES = [58, 58, 58, 44, 72] as const
const VALUES = [52, 34, 14, 8, 22] as const

/** the fields of a claim or a record, the last of them a file where it takes any */
export function FiledOutline({ rows = 4, file = true }: { rows?: number; file?: boolean }) {
  return (
    <Outline>
      {Array.from({ length: rows }, (_, row) => (
        <Wave key={row} at={row} xstyle={styles.line}>
          <span {...stylex.props(styles.name)}>
            <Bone w={NAMES[row % NAMES.length]!} />
          </span>
          <span {...stylex.props(styles.value)}>
            <Bone w={`${String(VALUES[row % VALUES.length]!)}%`} />
          </span>
        </Wave>
      ))}
      {file && (
        <Wave at={rows} xstyle={[styles.line, styles.file]}>
          <span {...stylex.props(styles.name)}>
            <Bone w={58} />
          </span>
          <Bone w={58} h={43} />
        </Wave>
      )}
    </Outline>
  )
}

/** one thing after another, with when it happened */
export function TrailOutline({ rows = 3 }: { rows?: number }) {
  return (
    <Outline>
      {Array.from({ length: rows }, (_, row) => (
        <Wave key={row} at={row} xstyle={styles.step}>
          <Bone w={18} h={18} round />
          <span {...stylex.props(styles.told)}>
            <span {...stylex.props(styles.toldLine)}>
              <Bone w={[42, 86, 64, 74][row % 4]!} />
              <Bone w={68} h={10} end />
            </span>
            {row > 0 && <Bone w={[0, 40, 58, 40][row % 4]!} h={10} />}
          </span>
        </Wave>
      ))}
    </Outline>
  )
}

/** groups with what each came to, and what stands under them */
export function StatementOutline() {
  return (
    <Outline>
      {[1, 4, 3].map((many, group) => (
        <Wave key={group} at={group * 2} xstyle={styles.part}>
          <div {...stylex.props(styles.row)}>
            <Bone w={66} h={14} />
            <Bone w={86} h={8} end />
            <Bone w={84} h={14} />
          </div>
          {Array.from({ length: many }, (_, row) => (
            <div key={row} {...stylex.props(styles.row, styles.deep)}>
              <Bone w={`${String(16 + ((row * 5 + group * 3) % 4) * 7)}%`} />
              <Bone w={38} end />
            </div>
          ))}
        </Wave>
      ))}
    </Outline>
  )
}
