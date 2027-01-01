import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { FolioRise } from '@qualy/ui/folio'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useIsBelow } from '@qualy/ui/use-mobile'
import type { Term } from '../api.ts'
import { termGroups } from './term-groups.ts'
import * as m from '#messages'

const styles = stylex.create({
  terms: {
    display: 'grid',
    gridTemplateColumns: 'minmax(64px, max-content) minmax(0, 1fr)',
    columnGap: 14,
    rowGap: 11,
    margin: 0,
    fontSize: { default: 13.5, [breakpoints.phone]: 15 },
    lineHeight: { default: '21px', [breakpoints.phone]: '23px' },
  },
  group: { display: 'contents' },
  what: { color: tokens.mutedForeground },
  value: { margin: 0, textWrap: 'var(--q-tidy-wrap)' },
  list: { margin: 0, padding: 0, listStyle: 'none' },
  item: { paddingBlockEnd: { default: 3, ':last-child': 0 } },
  told: { padding: '16px 18px 18px' },
  toldHead: { margin: 0, fontSize: 15, lineHeight: '22px', fontWeight: 600 },
  key: {
    padding: 0,
    borderWidth: 0,
    borderRadius: 4,
    font: 'inherit',
    whiteSpace: 'nowrap',
    color: tokens.foreground,
    backgroundColor: 'transparent',
    textDecorationLine: 'underline',
    textDecorationColor: {
      default: `color-mix(in oklab, ${tokens.foreground} 35%, transparent)`,
      ':hover': 'currentColor',
    },
    textUnderlineOffset: 3,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
})

/** what is read, by whom, for what and for how long */
export function Terms({ terms }: { readonly terms: readonly Term[] }) {
  return (
    <dl {...stylex.props(styles.terms)}>
      {termGroups(terms).map(({ name, lines }) => (
        <div key={name} {...stylex.props(styles.group)}>
          <dt {...stylex.props(styles.what)}>{name}</dt>
          <dd {...stylex.props(styles.value)}>
            {lines.length === 1 ? (
              lines[0]
            ) : (
              <ul {...stylex.props(styles.list)}>
                {lines.map((line) => (
                  <li key={line} {...stylex.props(styles.item)}>
                    {line}
                  </li>
                ))}
              </ul>
            )}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** the same behind a key: beside the words that ask at a desk, and from below in the hand */
export function TermsKey({
  terms,
  side = 'top',
}: {
  readonly terms: readonly Term[]
  readonly side?: 'top' | 'bottom'
}) {
  const [open, setOpen] = useState(false)
  const hand = useIsBelow(768)
  if (hand) {
    return (
      <>
        <button type="button" onClick={() => setOpen(true)} {...stylex.props(styles.key)}>
          {m.terms_open()}
        </button>
        <FolioRise open={open} title={m.terms_title()} onClose={() => setOpen(false)}>
          <Terms terms={terms} />
        </FolioRise>
      </>
    )
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" {...stylex.props(styles.key)}>
          {m.terms_open()}
        </button>
      </PopoverTrigger>
      <PopoverContent
        side={side}
        align={side === 'top' ? 'end' : 'start'}
        width={448}
        sideOffset={8}
        aria-label={m.terms_title()}
        xstyle={styles.told}
      >
        <h3 {...stylex.props(styles.toldHead)}>{m.terms_title()}</h3>
        <Terms terms={terms} />
      </PopoverContent>
    </Popover>
  )
}
