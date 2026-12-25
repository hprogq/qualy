import * as stylex from '@stylexjs/stylex'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { useIsMobile } from '@qualy/ui/use-mobile'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'

const styles = stylex.create({
  choice: { display: 'flex', flexDirection: 'column', gap: 7 },
  name: { fontWeight: 500 },
  many: {
    marginInlineStart: 6,
    fontSize: 13,
    fontWeight: 400,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
})

export interface Option {
  readonly value: string
  readonly name: string
  readonly many?: number | undefined
}

/** one choice out of a few, laid out side by side, with how many each comes to; none where there is no choice */
export function Options({
  name,
  value,
  options,
  onChoose,
}: {
  name: string
  value: string
  options: readonly Option[]
  onChoose: (value: string) => void
}) {
  const phone = useIsMobile()
  // one way of doing it is no choice
  if (options.length < 2) return null
  return (
    <div {...stylex.props(styles.choice)}>
      <span {...stylex.props(styles.name)}>{name}</span>
      <ToggleGroup
        aria-label={name}
        fill
        size={phone ? 'touch' : 'sm'}
        orientation={phone && options.length > 2 ? 'vertical' : 'horizontal'}
        value={value}
        onValueChange={onChoose}
      >
        {options.map((option) => (
          <ToggleGroupItem key={option.value} value={option.value}>
            {option.name}
            {option.many !== undefined && (
              <span {...stylex.props(styles.many)}>{m.queue_many({ count: option.many })}</span>
            )}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  )
}
