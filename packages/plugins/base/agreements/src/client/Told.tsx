import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { OwnAgreement } from './api.ts'
import { declinedOf } from './asked-words.ts'
import * as m from '#messages'

// What somebody would agree to, fact by fact, with what was not there when
// they answered before marked as new, and what it comes to not to agree.

const styles = stylex.create({
  facts: {
    margin: 0,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: { default: '22px', [breakpoints.phone]: '24px' },
  },
  fact: {
    display: 'grid',
    gridTemplateColumns: {
      default: '104px minmax(0, 1fr)',
      [breakpoints.phone]: '88px minmax(0, 1fr)',
    },
    columnGap: 16,
    paddingBlock: 13,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  what: { color: tokens.mutedForeground },
  value: { minWidth: 0, margin: 0, overflowWrap: 'anywhere', textWrap: 'pretty' },
  lines: { display: 'grid', rowGap: 4, margin: 0, padding: 0, listStyle: 'none' },
  fresh: {
    display: 'inline-block',
    marginInlineStart: 8,
    paddingInline: 6,
    borderRadius: 5,
    fontSize: 12,
    lineHeight: '18px',
    fontWeight: 500,
    verticalAlign: '1px',
    color: tokens.successForeground,
    backgroundColor: `color-mix(in oklab, ${tokens.success} 14%, ${tokens.surface})`,
  },
})

export function Told({ one }: { readonly one: OwnAgreement }) {
  return (
    <dl {...stylex.props(styles.facts)}>
      {one.told?.facts.map(({ name, lines }) => (
        <div key={name} {...stylex.props(styles.fact)}>
          <dt {...stylex.props(styles.what)}>{name}</dt>
          <dd {...stylex.props(styles.value)}>
            <ul {...stylex.props(styles.lines)}>
              {lines.map(({ text, fresh }) => (
                <li key={text} data-fresh={fresh || undefined}>
                  {text}
                  {fresh && <span {...stylex.props(styles.fresh)}>{m.ask_fresh()}</span>}
                </li>
              ))}
            </ul>
          </dd>
        </div>
      ))}
      <div data-declined="" {...stylex.props(styles.fact)}>
        <dt {...stylex.props(styles.what)}>{m.ask_declined()}</dt>
        <dd {...stylex.props(styles.value)}>{declinedOf(one)}</dd>
      </div>
    </dl>
  )
}
