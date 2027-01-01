import * as stylex from '@stylexjs/stylex'
import { Switch } from '@qualy/ui/switch'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { OPERATION_GROUPS, PERMISSION_WORDS } from '../phase/operation-words.ts'
import type { Stage } from './plan.ts'
import { UnsavedDot } from './StageDot.tsx'
import type { Stages } from './use-stages.ts'

const styles = stylex.create({
  group: {
    margin: 0,
    paddingBlock: { default: '11px 3px', [breakpoints.phone]: '18px 2px' },
    fontSize: { default: 12.5, [breakpoints.phone]: 14 },
    lineHeight: { default: '18px', [breakpoints.phone]: '22px' },
    fontWeight: { default: 500, [breakpoints.phone]: 600 },
    color: { default: tokens.mutedForeground, [breakpoints.phone]: tokens.foreground },
  },
  act: {
    display: 'flex',
    minHeight: { default: 38, [breakpoints.phone]: 56 },
    alignItems: 'center',
    columnGap: 14,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    borderBlockEndWidth: { default: 0, [breakpoints.phone]: 1 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    cursor: 'pointer',
  },
  still: { cursor: 'default', color: tokens.mutedForeground },
  words: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexDirection: { default: 'row', [breakpoints.phone]: 'column' },
    alignItems: { default: 'center', [breakpoints.phone]: 'flex-start' },
    columnGap: 14,
  },
  name: { width: { default: 132, [breakpoints.phone]: 'auto' }, flexShrink: 0 },
  about: {
    minWidth: 0,
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
  seat: { flexShrink: 0, marginInlineEnd: -7 },
})

/** every action a stage may open, turned on and off one by one */
export function StageActs({ work, stage }: { work: Stages; stage: Stage }) {
  const { may, kept, put } = work
  const was = kept.find(({ id }) => id === stage.id)!
  const still = stage.standing === 'over' || !may
  return OPERATION_GROUPS.map(({ key, name, codes }) => (
    <section key={key} aria-label={name()}>
      <h3 {...stylex.props(styles.group)}>{name()}</h3>
      {codes.map((code) => {
        const { label, hint } = PERMISSION_WORDS[code]
        const on = stage.opens.includes(code)
        return (
          <label key={code} data-act={code} {...stylex.props(styles.act, still && styles.still)}>
            <span {...stylex.props(styles.words)}>
              <span {...stylex.props(styles.name)}>{label()}</span>
              <span {...stylex.props(styles.about)}>{hint()}</span>
            </span>
            {on !== was.opens.includes(code) && <UnsavedDot />}
            <span {...stylex.props(styles.seat)}>
              <Switch
                aria-label={label()}
                checked={on}
                disabled={still}
                onCheckedChange={(next) =>
                  put(stage.id, {
                    opens: next
                      ? [...stage.opens, code]
                      : stage.opens.filter((one) => one !== code),
                  })
                }
              />
            </span>
          </label>
        )
      })}
    </section>
  ))
}
