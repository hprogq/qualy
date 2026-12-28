import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { FolioFoot, FootSpace } from '@qualy/ui/folio'
import { Input } from '@qualy/ui/input'
import { RadioGroup, RadioGroupItem } from '@qualy/ui/radio-group'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Content } from '../api.ts'
import { Sparkle } from '../kit/Sparkle.tsx'
import { Tag } from '../kit/Tag.tsx'
import { Bar, Work } from './Bar.tsx'
import * as m from '#messages'

// What a model made of long passages nobody numbered, for somebody to say of
// each whether it is so. Where the passages say two things, one of them is
// chosen here or neither; and what they leave open stays out unless somebody
// writes down what it came to.

const styles = stylex.create({
  list: { margin: 0, padding: 0, listStyle: 'none', fontSize: 14, lineHeight: '22px' },
  one: {
    display: 'grid',
    gridTemplateColumns: '18px minmax(0, 1fr)',
    columnGap: 12,
    paddingBlock: 13,
    paddingInline: { default: 24, [breakpoints.phone]: 16 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  due: { backgroundColor: `color-mix(in oklab, ${tokens.warning} 7%, transparent)` },
  tick: { display: 'grid', height: 22, placeItems: 'center' },
  head: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 10 },
  text: { textWrap: 'pretty', overflowWrap: 'anywhere' },
  strong: { fontWeight: 500 },
  from: { marginBlockStart: 3, fontSize: 13, lineHeight: '20px', color: tokens.mutedForeground },
  link: {
    padding: 0,
    borderWidth: 0,
    borderRadius: 4,
    font: 'inherit',
    color: 'inherit',
    backgroundColor: 'transparent',
    textDecorationLine: 'underline',
    textDecorationColor: {
      default: 'color-mix(in oklab, currentColor 35%, transparent)',
      ':hover': 'currentColor',
    },
    textUnderlineOffset: 3,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  odd: { color: tokens.warningForeground },
  ways: { display: 'grid', gap: 0, marginBlockStart: 6 },
  way: { display: 'flex', minHeight: 34, alignItems: 'center', gap: 10, cursor: 'pointer' },
  wayFrom: { marginInlineStart: 'auto', fontSize: 13, whiteSpace: 'nowrap' },
  own: { marginBlockStart: 6 },
  made: { display: 'inline-flex', alignItems: 'center', gap: 5 },
  none: { margin: 0, paddingBlock: 28, paddingInline: 24, color: tokens.surfaceMutedForeground },
})

type Drafts = NonNullable<Content['drafts']>
type Quote = Drafts['open'][number]['from']

export interface TakenDrafts {
  readonly points: readonly { readonly at: number; readonly text: string }[]
  readonly disputes: readonly { readonly at: number; readonly text: string }[]
  readonly open: readonly { readonly at: number; readonly text: string }[]
}

const own = 'own'

export function DraftsPane({
  drafts,
  names,
  busy,
  onSee,
  onTake,
  onLeave,
}: {
  readonly drafts: Drafts
  readonly names: ReadonlyMap<string, string>
  readonly busy: boolean
  /** shows where some words stand */
  readonly onSee: (clauseId: string) => void
  readonly onTake: (taken: TakenDrafts) => void
  readonly onLeave: () => void
}) {
  const [left, setLeft] = useState<ReadonlySet<number>>(
    () => new Set(drafts.points.flatMap(({ odd }, at) => (odd ? [at] : []))),
  )
  /** which side of a dispute, or `own` */
  const [sides, setSides] = useState<Readonly<Record<number, string>>>({})
  const [disputed, setDisputed] = useState<Readonly<Record<number, string>>>({})
  const [settling, setSettling] = useState<Readonly<Record<number, boolean>>>({})
  const [settled, setSettled] = useState<Readonly<Record<number, string>>>({})

  const points = drafts.points.flatMap(({ text }, at) => (left.has(at) ? [] : [{ at, text }]))
  const disputes = drafts.disputes.flatMap(({ sides: ways }, at) => {
    const chosen = sides[at]
    const text = chosen === own ? disputed[at]?.trim() : ways[Number(chosen)]?.words
    return chosen === undefined || !text ? [] : [{ at, text }]
  })
  const open = drafts.open.flatMap((_, at) => {
    const text = settling[at] ? settled[at]?.trim() : undefined
    return text ? [{ at, text }] : []
  })
  const many = points.length + disputes.length + open.length
  const undecided = drafts.disputes.length - disputes.length
  const nothing = drafts.points.length + drafts.disputes.length + drafts.open.length === 0

  const place = ({ clauseId }: Quote) => (
    <button type="button" onClick={() => onSee(clauseId)} {...stylex.props(styles.link)}>
      {names.get(clauseId)}
    </button>
  )
  return (
    <Work
      label={m.drafts_title()}
      bar={
        <Bar
          title={m.drafts_title()}
          note={
            <span {...stylex.props(styles.made)}>
              <Sparkle size={13} says={false} />
              {m.drafts_note()}
            </span>
          }
        />
      }
      foot={
        <FolioFoot acting label={m.drafts_title()}>
          <FootSpace>
            {undecided === 0
              ? m.drafts_chosen({ count: many })
              : m.drafts_chosenOpen({ count: many, left: undecided })}
          </FootSpace>
          <Button variant="outline" disabled={busy} onClick={onLeave}>
            {m.drafts_leave()}
          </Button>
          <Button
            disabled={busy || many === 0}
            onClick={() => onTake({ points, disputes, open })}
            data-testid="drafts-take"
          >
            {m.drafts_take()}
          </Button>
        </FolioFoot>
      }
    >
      {nothing && <p {...stylex.props(styles.none)}>{m.drafts_none()}</p>}
      <ul {...stylex.props(styles.list)}>
        {drafts.points.map(({ text, from, odd }, at) => (
          <li key={`p${String(at)}`} {...stylex.props(styles.one)}>
            <span {...stylex.props(styles.tick)}>
              <Checkbox
                aria-label={text}
                checked={!left.has(at)}
                onCheckedChange={(on) =>
                  setLeft((held) => {
                    const next = new Set(held)
                    if (on) next.delete(at)
                    else next.add(at)
                    return next
                  })
                }
              />
            </span>
            <div>
              <span {...stylex.props(styles.text)}>{text}</span>
              <div {...stylex.props(styles.from)}>
                {m.drafts_from()}{' '}
                {[...new Map(from.map((quote) => [quote.clauseId, quote])).values()].map(
                  (quote, n) => (
                    <span key={quote.clauseId}>
                      {n > 0 && m.words_and()}
                      {place(quote)}
                    </span>
                  ),
                )}
              </div>
              {odd && <div {...stylex.props(styles.from, styles.odd)}>{m.drafts_odd()}</div>}
            </div>
          </li>
        ))}
        {drafts.disputes.map(({ about, sides: ways }, at) => (
          <li key={`d${String(at)}`} {...stylex.props(styles.one, styles.due)}>
            <span {...stylex.props(styles.tick)}>
              <Checkbox
                aria-label={about}
                checked={disputes.some((one) => one.at === at)}
                disabled
              />
            </span>
            <div>
              <div {...stylex.props(styles.head)}>
                <span {...stylex.props(styles.text, styles.strong)}>{about}</span>
                <Tag tone="due">{m.drafts_dispute()}</Tag>
              </div>
              <RadioGroup
                aria-label={about}
                value={sides[at] ?? ''}
                onValueChange={(value) => setSides((held) => ({ ...held, [at]: value }))}
                xstyle={styles.ways}
              >
                {ways.map((side, n) => (
                  <label key={n} {...stylex.props(styles.way)}>
                    <RadioGroupItem value={String(n)} />
                    <span>{m.quoted({ words: side.words })}</span>
                    <span {...stylex.props(styles.from, styles.wayFrom)}>{place(side)}</span>
                  </label>
                ))}
              </RadioGroup>
              <Input
                aria-label={m.drafts_own()}
                placeholder={m.drafts_ownPlaceholder()}
                value={disputed[at] ?? ''}
                maxLength={1000}
                onChange={(event) => {
                  const text = event.target.value
                  setDisputed((held) => ({ ...held, [at]: text }))
                  setSides((held) => ({ ...held, [at]: own }))
                }}
                className={stylex.props(styles.own).className}
              />
            </div>
          </li>
        ))}
        {drafts.open.map(({ about, from }, at) => (
          <li key={`o${String(at)}`} {...stylex.props(styles.one, styles.due)}>
            <span {...stylex.props(styles.tick)}>
              <Checkbox aria-label={about} checked={open.some((one) => one.at === at)} disabled />
            </span>
            <div>
              <div {...stylex.props(styles.head)}>
                <span {...stylex.props(styles.text, styles.strong)}>{about}</span>
                <Tag tone="due">{m.drafts_open()}</Tag>
              </div>
              <div {...stylex.props(styles.from)}>
                {m.quoted({ words: from.words })} {place(from)}
              </div>
              <RadioGroup
                aria-label={about}
                value={settling[at] ? 'yes' : 'no'}
                onValueChange={(value) =>
                  setSettling((held) => ({ ...held, [at]: value === 'yes' }))
                }
                xstyle={styles.ways}
              >
                <label {...stylex.props(styles.way)}>
                  <RadioGroupItem value="no" />
                  <span>{m.drafts_openLeave()}</span>
                </label>
                <label {...stylex.props(styles.way)}>
                  <RadioGroupItem value="yes" />
                  <span>{m.drafts_openTake()}</span>
                </label>
              </RadioGroup>
              {settling[at] && (
                <Input
                  autoFocus
                  aria-label={m.drafts_settled()}
                  placeholder={m.drafts_settledPlaceholder()}
                  value={settled[at] ?? ''}
                  maxLength={1000}
                  onChange={(event) => {
                    const text = event.target.value
                    setSettled((held) => ({ ...held, [at]: text }))
                  }}
                  className={stylex.props(styles.own).className}
                />
              )}
            </div>
          </li>
        ))}
      </ul>
    </Work>
  )
}
