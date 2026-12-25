import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useTemplateChoices } from '../phase/template-choices.tsx'
import type { Stages } from './use-stages.ts'
import * as m from '#messages'

const styles = stylex.create({
  root: {
    paddingBlock: '26px 32px',
    paddingInline: { default: 28, [breakpoints.phone]: 0 },
  },
  title: { margin: 0, fontSize: 16, lineHeight: '24px', fontWeight: 600 },
  says: { margin: 0, marginBlock: '2px 16px', color: tokens.surfaceMutedForeground },
  line: {
    display: 'flex',
    alignItems: 'center',
    gap: 16,
    paddingBlock: 16,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  words: { minWidth: 0, flexGrow: 1 },
  name: { display: 'flex', flexWrap: 'wrap', columnGap: 10, fontWeight: 600 },
  many: { fontWeight: 400, color: tokens.mutedForeground },
  steps: { display: 'flex', flexWrap: 'wrap', gap: 6, marginBlockStart: 8 },
  step: {
    paddingBlock: 2,
    paddingInline: 10,
    borderRadius: 7,
    fontSize: 13,
    lineHeight: '20px',
    backgroundColor: tokens.surfaceMuted,
  },
  key: { height: { default: null, [breakpoints.phone]: 44 }, flexShrink: 0 },
})

/** a round without stages: a whole timeline to begin with, or one stage after another */
export function NoStages({ work }: { work: Stages }) {
  const lines = useTemplateChoices('timeline')
  const { apply, may } = work
  return (
    <div {...stylex.props(styles.root)}>
      <h3 {...stylex.props(styles.title)}>{m.stages_noneYet()}</h3>
      <p {...stylex.props(styles.says)}>
        {may ? (lines.items.length > 0 ? m.stages_noneSays() : m.stages_noneAdd()) : ''}
      </p>
      {may &&
        lines.items.map(({ id, name, phases }) => (
          <div key={id} {...stylex.props(styles.line)}>
            <div {...stylex.props(styles.words)}>
              <div {...stylex.props(styles.name)}>
                {name}
                <span {...stylex.props(styles.many)}>
                  {m.stages_count({ count: phases.length })}
                </span>
              </div>
              <div {...stylex.props(styles.steps)}>
                {phases.map((phase, index) => (
                  <span key={index} {...stylex.props(styles.step)}>
                    {phase.displayName}
                  </span>
                ))}
              </div>
            </div>
            <Button
              variant="outline"
              aria-label={m.stages_applyOf({ name })}
              disabled={apply.isPending}
              onClick={() => apply.mutate(id)}
              className={stylex.props(styles.key).className}
            >
              {m.stages_apply()}
            </Button>
          </div>
        ))}
      {may && lines.controls}
    </div>
  )
}
