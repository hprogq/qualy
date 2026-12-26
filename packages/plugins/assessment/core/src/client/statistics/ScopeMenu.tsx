import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon, SearchIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { FolioRise } from '@qualy/ui/folio'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { SearchField } from '@qualy/ui/search-field'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useFind } from '../table/use-find.ts'
import { useWhole } from './format.ts'
import { keys } from './key-styles.ts'
import type { Scope } from './use-scope.ts'
import * as m from '#messages'

// Whose statistics they are: everybody a reader is told of, or the people of
// any units of the round, a unit with everything below it. Each press counts
// at once; what a phone keeps at the foot only shuts the list.

const styles = stylex.create({
  window: { gap: 0, padding: 0, overflow: 'hidden' },
  find: {
    padding: 8,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  findPhone: { paddingBlockEnd: 8 },
  glyph: { width: 14, height: 14 },
  list: { maxHeight: 380, overflowY: 'auto', overscrollBehavior: 'contain', padding: 6 },
  unit: {
    position: 'relative',
    borderRadius: 7,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
  },
  label: {
    display: 'flex',
    minHeight: 34,
    alignItems: 'center',
    gap: 10,
    paddingInlineEnd: 8,
    cursor: 'pointer',
  },
  labelPhone: { minHeight: 48, fontSize: 15 },
  inset: (depth: number) => ({ paddingInlineStart: 8 + Math.min(depth, 9) * 24 }),
  words: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  on: { fontWeight: 600 },
  many: {
    marginInlineStart: 'auto',
    flexShrink: 0,
    fontSize: 13,
    fontWeight: 400,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  // the count gives its place to the key while a pointer or the keys are on the line
  manyLeaves: {
    visibility: {
      default: 'visible',
      [stylex.when.ancestor(':hover')]: 'hidden',
      [stylex.when.ancestor(':focus-within')]: 'hidden',
    },
  },
  only: {
    position: 'absolute',
    insetInlineEnd: 4,
    top: 4,
    height: 26,
    paddingInline: 8,
    borderRadius: 6,
    fontSize: 12.5,
    backgroundColor: tokens.surfaceMuted,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
    opacity: {
      default: 0,
      ':focus-visible': 1,
      [stylex.when.ancestor(':hover')]: 1,
      [stylex.when.ancestor(':focus-within')]: 1,
    },
  },
  none: { margin: 0, paddingBlock: 9, paddingInline: 8, color: tokens.mutedForeground },
  foot: {
    display: 'flex',
    minHeight: 46,
    alignItems: 'center',
    gap: 8,
    paddingInline: '16px 8px',
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    fontSize: 13,
    color: tokens.surfaceMutedForeground,
  },
  clear: { marginInlineStart: 'auto' },
  footPhone: { display: 'flex', gap: 10 },
  footKey: { height: 46, flexGrow: 1, flexBasis: 0 },
})

export function ScopeMenu({ scope, compact }: { scope: Scope; compact: boolean }) {
  const [open, setOpen] = useState(false)
  const label = m.statistics_scopeNow({ name: scope.name })
  if (compact)
    return (
      <>
        <button
          type="button"
          data-testid="statistics-scope"
          aria-label={label}
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
          {...stylex.props(keys.key, keys.wide)}
        >
          <span {...stylex.props(styles.words)}>{scope.name}</span>
          <ChevronDownIcon aria-hidden {...stylex.props(keys.glyph)} />
        </button>
        <FolioRise
          open={open}
          onClose={() => setOpen(false)}
          title={m.statistics_scope()}
          foot={
            <div {...stylex.props(styles.footPhone)}>
              {!scope.all && (
                <Button
                  variant="outline"
                  onClick={scope.clear}
                  className={stylex.props(styles.footKey).className}
                >
                  {m.statistics_clear()}
                </Button>
              )}
              <Button
                onClick={() => setOpen(false)}
                className={stylex.props(styles.footKey).className}
              >
                {m.statistics_seeMany({ count: scope.people })}
              </Button>
            </div>
          }
        >
          <Units scope={scope} compact />
        </FolioRise>
      </>
    )
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        data-testid="statistics-scope"
        aria-label={label}
        {...stylex.props(keys.key, keys.tall, open && keys.open)}
      >
        <span {...stylex.props(styles.words)}>{scope.name}</span>
        <ChevronDownIcon aria-hidden {...stylex.props(keys.glyph)} />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        width={316}
        aria-label={m.statistics_scope()}
        fitViewport
        xstyle={styles.window}
      >
        <Units scope={scope} compact={false} />
        {!scope.all && (
          <div {...stylex.props(styles.foot)}>
            <span role="status">
              {m.statistics_chosen({ units: scope.ticks.tops.length, people: scope.people })}
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={scope.clear}
              className={stylex.props(styles.clear).className}
            >
              {m.statistics_clear()}
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}

function Units({ scope, compact }: { scope: Scope; compact: boolean }) {
  const [sought, setSought] = useState('')
  const find = useFind(sought, setSought)
  const whole = useWhole()
  const words = sought.trim().toLocaleLowerCase()
  const lines =
    words === ''
      ? scope.lines
      : scope.lines
          .filter(({ name }) => name.toLocaleLowerCase().includes(words))
          .map((line) => ({ ...line, depth: 0 }))
  return (
    <>
      <div {...stylex.props(compact ? styles.findPhone : styles.find)}>
        <SearchField
          aria-label={m.statistics_seekLabel()}
          placeholder={m.statistics_seekUnit()}
          lead={<SearchIcon aria-hidden {...stylex.props(styles.glyph)} />}
          input={find}
        />
      </div>
      <div
        role="group"
        aria-label={m.statistics_scope()}
        {...stylex.props(!compact && styles.list)}
      >
        {words === '' && (
          <div {...stylex.props(styles.unit)}>
            <label {...stylex.props(styles.label, compact && styles.labelPhone, styles.inset(0))}>
              <Checkbox checked={scope.all} onCheckedChange={scope.clear} />
              <span {...stylex.props(styles.words, scope.all && styles.on)}>{scope.everybody}</span>
              <span {...stylex.props(styles.many)}>
                {whole(scope.all ? scope.people : scope.lines.reduce(everybody, 0))}
              </span>
            </label>
          </div>
        )}
        {lines.length === 0 && <p {...stylex.props(styles.none)}>{m.statistics_noUnit()}</p>}
        {lines.map(({ id, name, depth, within }) => {
          const state = scope.ticks.stateOf(id)
          // where the same name stands twice, a search tells which of them it is
          const said = words === '' ? name : (scope.labels.get(id) ?? name)
          return (
            <div key={id} {...stylex.props(styles.unit, stylex.defaultMarker())}>
              <label
                {...stylex.props(styles.label, compact && styles.labelPhone, styles.inset(depth))}
              >
                <Checkbox checked={state} onCheckedChange={() => scope.turn(id)} />
                <span title={said} {...stylex.props(styles.words, state === true && styles.on)}>
                  {said}
                </span>
                <span {...stylex.props(styles.many, !compact && styles.manyLeaves)}>
                  {whole(within)}
                </span>
              </label>
              {!compact && (
                <button
                  type="button"
                  aria-label={m.statistics_onlyThat({ name: said })}
                  onClick={() => scope.only(id)}
                  {...stylex.props(styles.only)}
                >
                  {m.statistics_onlyThis()}
                </button>
              )}
            </div>
          )
        })}
      </div>
    </>
  )
}

/** whoever stands at the outermost units, which is everybody the units hold */
const everybody = (sum: number, { depth, within }: Scope['lines'][number]): number =>
  depth === 0 ? sum + within : sum
