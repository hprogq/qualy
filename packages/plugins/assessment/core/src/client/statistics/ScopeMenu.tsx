import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon, ChevronRightIcon, SearchIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { FolioRise } from '@qualy/ui/folio'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { SearchField } from '@qualy/ui/search-field'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useFind } from '@qualy/web-table/use-find'
import { useUnitTree } from '@qualy/web-table/use-unit-tree'
import { useWhole } from './format.ts'
import { keys } from './key-styles.ts'
import type { Scope } from './use-scope.ts'
import * as m from '#messages'

// Whose statistics they are: everybody a reader is told of, or the people of
// any units of the round, a unit with everything below it. Each press counts
// at once; what a phone keeps at the foot only shuts the list. Where there are
// too many units for a list, the outermost stand there and open one by one.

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
  // ---- where they fold ----
  line: { display: 'flex', alignItems: 'center' },
  lineInset: (depth: number) => ({ paddingInlineStart: 2 + Math.min(depth, 9) * 20 }),
  fold: {
    display: 'grid',
    width: 24,
    height: 34,
    flexShrink: 0,
    placeItems: 'center',
    borderRadius: 6,
    color: tokens.mutedForeground,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  foldPhone: { width: 36, height: 48 },
  turned: { transform: 'rotate(90deg)' },
  bare: { width: 24, flexShrink: 0 },
  barePhone: { width: 36 },
  folding: { minWidth: 0, flexGrow: 1, paddingInlineStart: 2 },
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
  // the way to what was chosen as it was opened: nothing folds away under the hand
  const [chosen] = useState(() => scope.ticks.tops.map(({ id }) => id))
  const tree = useUnitTree(scope.units, chosen)
  const find = useFind(tree.sought, tree.setSought)
  const whole = useWhole()
  const { found } = tree
  const lines =
    found === null
      ? tree.lines
      : found.map((unit) => ({ ...unit, depth: 0, open: null, onTurn: () => {} }))
  const folds = tree.folds && found === null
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
        {found === null && (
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
        {lines.map(({ id, name, depth, within, open, onTurn }) => {
          const state = scope.ticks.stateOf(id)
          // where the same name stands twice, a search tells which of them it is
          const said = found === null ? name : (scope.labels.get(id) ?? name)
          return (
            <div
              key={id}
              {...stylex.props(
                styles.unit,
                folds && styles.line,
                folds && styles.lineInset(depth),
                stylex.defaultMarker(),
              )}
            >
              {folds &&
                (open === null ? (
                  <span {...stylex.props(styles.bare, compact && styles.barePhone)} />
                ) : (
                  <button
                    type="button"
                    aria-label={(open ? m.people_fold : m.people_unfold)({ unit: name })}
                    aria-expanded={open}
                    onClick={onTurn}
                    {...stylex.props(styles.fold, compact && styles.foldPhone)}
                  >
                    <ChevronRightIcon
                      aria-hidden
                      {...stylex.props(styles.glyph, open && styles.turned)}
                    />
                  </button>
                ))}
              <label
                {...stylex.props(
                  styles.label,
                  compact && styles.labelPhone,
                  folds ? styles.folding : styles.inset(depth),
                )}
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
        {tree.more > 0 && (
          <p {...stylex.props(styles.none)}>{m.people_moreUnits({ count: tree.more })}</p>
        )}
      </div>
    </>
  )
}

/** whoever stands at the outermost units, which is everybody the units hold */
const everybody = (sum: number, { depth, within }: Scope['lines'][number]): number =>
  depth === 0 ? sum + within : sum
