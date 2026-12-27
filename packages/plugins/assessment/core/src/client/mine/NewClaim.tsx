import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { SearchIcon } from 'lucide-react'
import { noAutofill } from '@qualy/ui/autofill'
import { AtWidth } from '@qualy/ui/at-width'
import { Button } from '@qualy/ui/button'
import { FolioRise } from '@qualy/ui/folio'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useClaimHand } from '../claims/own/hand.ts'
import type { OwnClaims } from '../claims/own/use-own-claims.ts'
import type { ItemDto } from '../entry/model.ts'
import { choicesOf } from './choices.ts'
import type { TreeSection } from './tree.ts'
import * as m from '#messages'

// Beginning a claim: which question it answers is chosen first, from a list
// of the ones that take one, and then its form opens.

const styles = stylex.create({
  panel: { display: 'flex', flexDirection: 'column', gap: 0, padding: 0, overflow: 'hidden' },
  find: {
    display: 'flex',
    flexShrink: 0,
    height: { default: 46, [breakpoints.phone]: 48 },
    alignItems: 'center',
    gap: 10,
    paddingInline: { default: 16, [breakpoints.phone]: 0 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    color: tokens.mutedForeground,
  },
  glyph: { width: 15, height: 15, flexShrink: 0 },
  input: {
    minWidth: 0,
    flexGrow: 1,
    borderWidth: 0,
    outline: 'none',
    backgroundColor: 'transparent',
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    color: tokens.foreground,
    '::placeholder': { color: tokens.mutedForeground },
  },
  list: {
    maxHeight: { default: 380, [breakpoints.phone]: 'none' },
    overflowY: { default: 'auto', [breakpoints.phone]: 'visible' },
    overscrollBehaviorY: 'contain',
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
    paddingBlockStart: 4,
    paddingBlockEnd: 10,
    paddingInline: { default: 8, [breakpoints.phone]: 0 },
  },
  group: {
    display: 'flex',
    paddingBlockStart: 10,
    paddingBlockEnd: 4,
    paddingInline: { default: 8, [breakpoints.phone]: 0 },
    fontSize: { default: 12.5, [breakpoints.phone]: 13 },
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  groupName: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  tail: { flexShrink: 0, marginInlineStart: 'auto', paddingInlineStart: 10 },
  item: {
    display: 'flex',
    width: '100%',
    minHeight: { default: 36, [breakpoints.phone]: 48 },
    alignItems: 'center',
    paddingInline: { default: 8, [breakpoints.phone]: 0 },
    borderRadius: 7,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '20px',
    textAlign: 'start',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
    ':disabled': {
      cursor: 'default',
      backgroundColor: 'transparent',
      color: tokens.mutedForeground,
    },
  },
  many: {
    fontSize: 12.5,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  none: { margin: 0, paddingBlock: 28, textAlign: 'center', color: tokens.mutedForeground },
})

function Choices({
  own,
  sections,
  onPick,
}: {
  own: OwnClaims
  sections: readonly TreeSection[]
  onPick: (item: ItemDto) => void
}) {
  const [find, setFind] = useState('')
  const choices = choicesOf(own, sections, find)
  return (
    <>
      <label {...stylex.props(styles.find)}>
        <SearchIcon aria-hidden {...stylex.props(styles.glyph)} />
        <input
          {...noAutofill}
          type="search"
          aria-label={m.mine_findItem()}
          placeholder={m.mine_findItem()}
          value={find}
          onChange={(event) => setFind(event.target.value)}
          {...stylex.props(styles.input)}
        />
      </label>
      <div {...stylex.props(styles.list)}>
        {choices.length === 0 && (
          <p role="status" {...stylex.props(styles.none)}>
            {m.mine_noItem()}
          </p>
        )}
        {choices.map((choice) => (
          <div key={`${choice.path}:${choice.items[0]!.item.id}`}>
            {choice.path !== '' && (
              <div {...stylex.props(styles.group)}>
                <span {...stylex.props(styles.groupName)}>{choice.path}</span>
                {choice.full && <span {...stylex.props(styles.tail)}>{m.mine_full()}</span>}
              </div>
            )}
            {choice.items.map(({ item, says, open }) => (
              <button
                key={item.id}
                type="button"
                data-item={item.id}
                disabled={!open}
                onClick={() => onPick(item)}
                {...stylex.props(styles.item)}
              >
                <span {...stylex.props(styles.groupName)}>{item.title}</span>
                <span {...stylex.props(styles.tail, styles.many)}>{says}</span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </>
  )
}

export function NewClaim({ own, sections }: { own: OwnClaims; sections: readonly TreeSection[] }) {
  const [open, setOpen] = useState(false)
  const hand = useClaimHand()
  const pick = (item: ItemDto) => {
    setOpen(false)
    hand.file(item)
  }
  return (
    <>
      <AtWidth from={768}>
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button data-testid="new-claim" disabled={hand.busy}>
              {m.mine_new()}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" width={348} aria-label={m.mine_newOn()} xstyle={styles.panel}>
            <Choices own={own} sections={sections} onPick={pick} />
          </PopoverContent>
        </Popover>
      </AtWidth>
      <AtWidth below={768}>
        <Button data-testid="new-claim" disabled={hand.busy} onClick={() => setOpen(true)}>
          {m.mine_new()}
        </Button>
        <FolioRise open={open} title={m.mine_newOn()} onClose={() => setOpen(false)}>
          <Choices own={own} sections={sections} onPick={pick} />
        </FolioRise>
      </AtWidth>
    </>
  )
}
