import * as stylex from '@stylexjs/stylex'
import { sheaf } from '@qualy/ui/sheaf/widths.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { OwnAgreement } from './api.ts'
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
  // on a page of its own it has the room of one; the measure of a phone's lines is
  // that no line of the longest facts ends with a character by itself
  factsOfPage: {
    fontSize: { default: 15, [sheaf.hand]: 'clamp(13.5px, calc((100cqw - 58px) / 22), 15px)' },
    lineHeight: {
      default: 'clamp(22px, calc(var(--sheaf-tall) * 0.0275), 25px)',
      [sheaf.hand]: '24px',
    },
  },
  factOfPage: {
    gridTemplateColumns: {
      default: '128px minmax(0, 1fr)',
      [sheaf.hand]: 'calc(5em + 1px) minmax(0, 1fr)',
    },
    columnGap: { default: 16, [sheaf.hand]: 8 },
    paddingBlock: {
      default: 'clamp(8px, calc(var(--sheaf-tall) * 0.0155), 14px)',
      [sheaf.hand]: 12,
    },
  },
  // the sheet's own foot is under it
  lastOfPage: { borderBlockEndWidth: 0 },
  linesOfPage: { rowGap: 0 },
  what: { color: tokens.mutedForeground },
  value: { minWidth: 0, margin: 0, overflowWrap: 'anywhere', textWrap: 'var(--q-tidy-wrap)' },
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

export function Told({
  one,
  page = false,
}: {
  readonly one: OwnAgreement
  /** it is what a page is about, and not a window over one */
  readonly page?: boolean
}) {
  const fact = [styles.fact, page && styles.factOfPage]
  return (
    <dl {...stylex.props(styles.facts, page && styles.factsOfPage)}>
      {one.told?.facts.map(({ name, lines }) => (
        <div key={name} {...stylex.props(fact)}>
          <dt {...stylex.props(styles.what)}>{name}</dt>
          <dd {...stylex.props(styles.value)}>
            <ul {...stylex.props(styles.lines, page && styles.linesOfPage)}>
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
      <div data-declined="" {...stylex.props(fact, page && styles.lastOfPage)}>
        <dt {...stylex.props(styles.what)}>{m.ask_declined()}</dt>
        <dd {...stylex.props(styles.value)}>{one.told?.declined}</dd>
      </div>
    </dl>
  )
}
