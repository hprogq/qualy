import * as stylex from '@stylexjs/stylex'
import { Switch } from '@qualy/ui/switch'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'

const styles = stylex.create({
  offer: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: 16,
    paddingBlockStart: 16,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    fontSize: 14,
    lineHeight: '22px',
  },
  name: { display: 'block', fontWeight: 500 },
  says: {
    display: 'block',
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
    textWrap: 'pretty',
  },
  // on the line of its name and at the edge, whatever room for a thumb it has around it
  key: { display: 'flex', marginBlock: -10, marginInlineStart: 'auto', marginInlineEnd: -7 },
})

/** whether the whole file is there for those who only read the clauses a question goes by */
export function OriginalSwitch({
  open,
  onChange,
}: {
  readonly open: boolean
  readonly onChange: (open: boolean) => void
}) {
  return (
    <div {...stylex.props(styles.offer)}>
      <span>
        <span {...stylex.props(styles.name)}>{m.original_open()}</span>
        <span {...stylex.props(styles.says)}>{m.original_openHint()}</span>
      </span>
      <span {...stylex.props(styles.key)}>
        <Switch checked={open} onCheckedChange={onChange} aria-label={m.original_open()} />
      </span>
    </div>
  )
}
