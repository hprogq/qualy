import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Checkbox } from '@qualy/ui/checkbox'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Menu } from '@qualy/web-table/menu'
import { menu } from '@qualy/web-table/menu-styles'
import { useColumnWords } from '@qualy/web-table/use-column-words'
import { kindWord } from '@qualy/web-table/kind-words'
import type { FindingsDto } from '../use-round-claims.ts'
import * as m from '#messages'

// How the claims of a question are compared: what has to be the same for them
// to be laid beside one another, and the field they are then looked at in.
// Every field says how much differs in it, so that nobody has to try them all.

const styles = stylex.create({
  row: { display: 'flex', flexWrap: 'wrap', columnGap: 28, rowGap: 10 },
  part: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 10 },
  wraps: { alignItems: 'flex-start' },
  name: {
    flexShrink: 0,
    fontSize: 13,
    lineHeight: { default: '34px', [breakpoints.phone]: '44px' },
    color: tokens.mutedForeground,
    whiteSpace: 'nowrap',
  },
  only: { minWidth: 0, fontSize: { default: 14, [breakpoints.phone]: 15 }, fontWeight: 500 },
  fields: { display: 'flex', minWidth: 0, flexWrap: 'wrap', gap: 4 },
  field: {
    display: 'inline-flex',
    height: { default: 34, [breakpoints.phone]: 44 },
    alignItems: 'center',
    gap: 7,
    paddingInline: 11,
    borderRadius: 8,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  fieldOn: {
    fontWeight: 600,
    color: tokens.foreground,
    backgroundColor: tokens.surfaceMuted,
  },
  many: { fontWeight: 600, color: tokens.foreground, fontVariantNumeric: 'tabular-nums' },
  none: { fontWeight: 400, color: tokens.mutedForeground },
})

export function CompareFields({
  findings,
  compared,
  whole,
  onLayBy,
  onCompareIn,
}: {
  findings: FindingsDto
  compared: NonNullable<FindingsDto['compared']>
  /** everybody's claims are looked at, which is what the figures are of */
  whole: boolean
  onLayBy: (keys: readonly string[]) => void
  onCompareIn: (key: string) => void
}) {
  const [open, setOpen] = useState(false)
  const words = useColumnWords()
  const { by } = compared
  const named = findings.by
    .filter(({ key }) => by.includes(key))
    .map(({ name }) => name)
    .join(m.records_pause())
  const here = findings.on.findIndex(({ key }) => key === compared.on)
  return (
    <div {...stylex.props(styles.row)}>
      <div {...stylex.props(styles.part)}>
        <span {...stylex.props(styles.name)}>{m.records_byField()}</span>
        {findings.by.length === 1 ? (
          <span {...stylex.props(styles.only)}>{named}</span>
        ) : (
          <Menu name={named} label={m.records_byField()} align="start" open={open} onOpen={setOpen}>
            <div role="group" aria-label={m.records_byField()} {...stylex.props(menu.list)}>
              {findings.by.map(({ key, name, kind }) => {
                const on = by.includes(key)
                return (
                  <label key={key} data-field={key} {...stylex.props(menu.line)}>
                    <Checkbox
                      checked={on}
                      // claims that need not be the same in anything are no groups
                      disabled={on && by.length === 1}
                      onCheckedChange={() =>
                        onLayBy(on ? by.filter((one) => one !== key) : [...by, key])
                      }
                    />
                    <span {...stylex.props(menu.name)}>{name}</span>
                    <span {...stylex.props(menu.many)}>{kindWord(kind)}</span>
                  </label>
                )
              })}
            </div>
          </Menu>
        )}
      </div>
      <div {...stylex.props(styles.part, styles.wraps)}>
        <span {...stylex.props(styles.name)}>{m.records_onField()}</span>
        <div
          role="radiogroup"
          aria-label={m.records_onField()}
          onKeyDown={(event) => {
            const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
            if (by === undefined) return
            event.preventDefault()
            const next = (here + by + findings.on.length) % findings.on.length
            onCompareIn(findings.on[next]!.key)
            event.currentTarget.querySelectorAll('button')[next]?.focus()
          }}
          {...stylex.props(styles.fields)}
        >
          {findings.on.map(({ key, name }) => {
            const told = compared.fields.find(({ column }) => column === key)
            const on = key === compared.on
            return (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={on}
                tabIndex={on ? 0 : -1}
                data-field={key}
                {...(whole && told !== undefined
                  ? {
                      'aria-label': m.records_fieldDiffers({
                        name,
                        compared: told.compared,
                        count: told.differing,
                      }),
                    }
                  : {})}
                onClick={() => onCompareIn(key)}
                {...stylex.props(styles.field, on && styles.fieldOn)}
              >
                {name}
                {whole && told !== undefined && (
                  <span {...stylex.props(styles.many, told.differing === 0 && styles.none)}>
                    {words.count(told.differing)}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
