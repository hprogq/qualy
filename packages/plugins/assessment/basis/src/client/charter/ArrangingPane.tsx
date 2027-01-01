import { type ReactNode, useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { CheckIcon, XIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { FolioFoot, FootSpace } from '@qualy/ui/folio'
import { IconKey } from '@qualy/ui/icon-key'
import { RadioGroup, RadioGroupItem } from '@qualy/ui/radio-group'
import { Textarea } from '@qualy/ui/textarea'
import { bench } from '@qualy/ui/theme/bench.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import type { Content } from '../api.ts'
import { Sparkle } from '../kit/Sparkle.tsx'
import { Bar, Columns } from './Bar.tsx'
import type { ArrangedPoint } from './text/acts.ts'
import { type Paragraph, paragraphsNamed, textOfParagraphs } from './text/paragraphs.ts'
import { SubBar, SubName } from './text/TextBar.tsx'
import { TextRows } from './text/TextRows.tsx'
import { useHand } from './text/use-hand.ts'
import * as m from '#messages'

// What a model made of the paragraphs of a file, beside those paragraphs: of
// each point somebody says whether it is so, in the model's words or in their
// own. Where the file says two things one of them is chosen here, or neither;
// what it leaves open is only named.

const styles = stylex.create({
  side: {
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    flexDirection: 'column',
    backgroundColor: tokens.surface,
  },
  scroll: {
    minHeight: 0,
    flexGrow: 1,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    outline: 'none',
    containerName: 'charter-text',
    containerType: 'inline-size',
  },
  column: { display: 'flex', minWidth: 0, minHeight: 0, flexGrow: 1, flexDirection: 'column' },
  pane: {
    display: 'flex',
    width: 'clamp(380px, 40%, 540px)',
    minHeight: 0,
    flexShrink: 0,
    flexDirection: 'column',
    borderInlineStartWidth: 1,
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: bench.edge,
  },
  spring: { flexGrow: 1 },
  list: { margin: 0, padding: 8, listStyle: 'none', fontSize: 14, lineHeight: '24px' },
  one: {
    display: 'grid',
    gridTemplateColumns: '24px minmax(0, 1fr)',
    paddingBlock: 12,
    paddingInline: 14,
    borderRadius: 9,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
  },
  here: { backgroundColor: tokens.surfaceMuted },
  refused: { color: tokens.mutedForeground, textDecorationLine: 'line-through' },
  number: { color: tokens.surfaceMutedForeground, fontVariantNumeric: 'tabular-nums' },
  words: { overflowWrap: 'anywhere', textWrap: 'var(--q-tidy-wrap)' },
  foot: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    marginBlockStart: 4,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
  },
  end: { marginInlineStart: 'auto' },
  taken: { display: 'inline-flex', alignItems: 'center', gap: 4 },
  ok: { flexShrink: 0, color: tokens.successForeground },
  odd: { margin: 0, fontSize: 13, lineHeight: '20px', color: tokens.warningForeground },
  ways: { display: 'grid', gap: 0, marginBlockStart: 4 },
  way: {
    display: 'flex',
    minHeight: 32,
    alignItems: 'flex-start',
    gap: 9,
    paddingBlock: 4,
    cursor: 'pointer',
  },
  wayFrom: {
    marginInlineStart: 'auto',
    flexShrink: 0,
    fontSize: 13,
    color: tokens.surfaceMutedForeground,
  },
  about: { fontWeight: 600 },
  open: {
    marginInline: 22,
    paddingBlock: '16px 24px',
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    fontSize: 13,
    lineHeight: '21px',
    color: tokens.surfaceMutedForeground,
  },
  openList: { margin: '4px -8px 0', padding: 0, listStyle: 'none' },
  openOne: {
    display: 'flex',
    width: '100%',
    gap: 14,
    paddingBlock: 5,
    paddingInline: 8,
    borderWidth: 0,
    borderRadius: 7,
    font: 'inherit',
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  none: { margin: 0, padding: '28px 22px', color: tokens.surfaceMutedForeground },
})

type Drafts = NonNullable<Content['drafts']>
type Quote = Drafts['open'][number]['from']
/** what somebody says of a point: it is so, it is not, or it is so in other words */
type Way = 'take' | 'leave' | 'change'

const NEITHER = 'neither'

export function ArrangingPane({
  title,
  drafts,
  paragraphs,
  keys,
  busy,
  onTake,
  onAgain,
  onLeave,
}: {
  readonly title: string
  readonly drafts: Drafts
  readonly paragraphs: readonly Paragraph[]
  /** what is done with the whole of the charter */
  readonly keys: ReactNode
  readonly busy: boolean
  readonly onTake: (points: readonly ArrangedPoint[]) => void
  readonly onAgain: () => void
  readonly onLeave: () => void
}) {
  // a number that is nowhere in what it was made of is for somebody to look at first
  const [ways, setWays] = useState<Readonly<Record<number, Way>>>(() =>
    Object.fromEntries(drafts.points.flatMap(({ odd }, at) => (odd ? [] : [[at, 'take']]))),
  )
  const [words, setWords] = useState<Readonly<Record<number, string>>>({})
  /** which side of each dispute is so, or neither */
  const [sides, setSides] = useState<Readonly<Record<number, string>>>({})
  const [seen, setSeen] = useState<string | null>(null)

  const known = useMemo(() => new Map(paragraphs.map((one) => [one.id, one])), [paragraphs])
  const text = useMemo(() => textOfParagraphs(paragraphs), [paragraphs])
  const quotes = useMemo(() => {
    const all = new Map<string, string[]>()
    for (const { passage, words: said } of [
      ...drafts.points.flatMap(({ from }) => from),
      ...drafts.disputes.flatMap(({ sides: some }) => some),
    ]) {
      all.set(passage, [...(all.get(passage) ?? []), said])
    }
    return all
  }, [drafts])
  const hand = useHand({
    rows: text.rows,
    store: null,
    said: () => undefined,
    onChoose: () => setSeen(null),
    onAsk: () => {},
  })
  const [box, setBox] = useState<HTMLDivElement | null>(null)

  const of = (from: readonly Quote[]) =>
    paragraphs.filter(({ id }) => from.some(({ passage }) => passage === id))
  const look = (key: string, from: readonly Quote[]) => {
    const places = of(from)
    hand.choose(places.map(({ id }) => id))
    setSeen(key)
    box
      ?.querySelector(`[data-clause="${CSS.escape(places[0]?.id ?? '')}"]`)
      ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }

  const taken = drafts.points.flatMap(({ text: said, from }, at): readonly ArrangedPoint[] => {
    const way = ways[at]
    if (way !== 'take' && way !== 'change') return []
    const body = (way === 'change' ? (words[at] ?? said) : said).trim()
    return body === '' ? [] : [{ body, lines: linesOf(from, known) }]
  })
  const chosen = drafts.disputes.flatMap(({ sides: some }, at): readonly ArrangedPoint[] => {
    const side = some[Number(sides[at])]
    return side === undefined ? [] : [{ body: side.words, lines: linesOf([side], known) }]
  })
  const waits =
    drafts.points.filter((_, at) => ways[at] === undefined).length +
    drafts.disputes.filter((_, at) => sides[at] === undefined).length
  const nothing = drafts.points.length + drafts.disputes.length === 0

  const source = (from: readonly Quote[]) => paragraphsNamed(of(from))
  return (
    <section aria-label={m.view_text()} {...stylex.props(styles.side)}>
      <Bar title={m.view_text()} note={m.text_paragraphs({ count: paragraphs.length })}>
        {keys}
      </Bar>
      <Columns>
        <div ref={setBox} tabIndex={-1} {...stylex.props(styles.scroll)}>
          <TextRows
            text={text}
            hand={hand}
            writes={false}
            title={title}
            facts={[]}
            paragraphs={paragraphs}
            bold={quotes}
          />
        </div>
        <section aria-label={m.arrange_title()} {...stylex.props(styles.pane)}>
          <SubBar>
            <Sparkle size={15} says={false} />
            <SubName>{m.arrange_title()}</SubName>
            {!nothing && (
              <span>
                {m.arrange_count({ count: drafts.points.length + drafts.disputes.length })}
              </span>
            )}
            <span {...stylex.props(styles.spring)} />
            <Button variant="ghost" size="sm" disabled={busy} onClick={onAgain}>
              {m.arrange_again()}
            </Button>
            <IconKey label={m.arrange_shut()} disabled={busy} onClick={onLeave}>
              <XIcon size={16} aria-hidden />
            </IconKey>
          </SubBar>
          <div tabIndex={-1} {...stylex.props(styles.scroll)}>
            {nothing && <p {...stylex.props(styles.none)}>{m.arrange_none()}</p>}
            <ol {...stylex.props(styles.list)}>
              {drafts.points.map(({ text: said, from, odd }, at) => {
                const key = `p${String(at)}`
                const way = ways[at]
                return (
                  <li
                    key={key}
                    data-testid="arranged-point"
                    data-way={way}
                    onClick={() => look(key, from)}
                    {...stylex.props(styles.one, seen === key && styles.here)}
                  >
                    <span {...stylex.props(styles.number)}>{at + 1}.</span>
                    <div>
                      {way === 'change' ? (
                        <Textarea
                          autoFocus
                          aria-label={m.arrange_words({ number: at + 1 })}
                          rows={2}
                          maxLength={1000}
                          value={words[at] ?? said}
                          onChange={(event) => {
                            const next = event.target.value
                            setWords((before) => ({ ...before, [at]: next }))
                          }}
                        />
                      ) : (
                        <span {...stylex.props(styles.words, way === 'leave' && styles.refused)}>
                          {said}
                        </span>
                      )}
                      {odd && <p {...stylex.props(styles.odd)}>{m.arrange_odd()}</p>}
                      <div {...stylex.props(styles.foot)}>
                        {source(from)}
                        <span {...stylex.props(styles.end)}>
                          <ToggleGroup
                            aria-label={said}
                            size="line"
                            value={way ?? ''}
                            onValueChange={(next) =>
                              next !== '' && setWays((before) => ({ ...before, [at]: next as Way }))
                            }
                          >
                            <ToggleGroupItem value="take">
                              <span {...stylex.props(styles.taken)}>
                                {way === 'take' && (
                                  <CheckIcon size={13} aria-hidden {...stylex.props(styles.ok)} />
                                )}
                                {m.arrange_take()}
                              </span>
                            </ToggleGroupItem>
                            <ToggleGroupItem value="leave">{m.arrange_refuse()}</ToggleGroupItem>
                            <ToggleGroupItem value="change">{m.arrange_change()}</ToggleGroupItem>
                          </ToggleGroup>
                        </span>
                      </div>
                    </div>
                  </li>
                )
              })}
              {drafts.disputes.map(({ about, sides: some }, at) => {
                const key = `d${String(at)}`
                return (
                  <li
                    key={key}
                    data-testid="arranged-dispute"
                    onClick={() => look(key, some)}
                    {...stylex.props(styles.one, seen === key && styles.here)}
                  >
                    <span {...stylex.props(styles.number)}>{drafts.points.length + at + 1}.</span>
                    <div>
                      <span {...stylex.props(styles.words, styles.about)}>{about}</span>
                      <p {...stylex.props(styles.odd)}>{m.arrange_dispute()}</p>
                      <RadioGroup
                        aria-label={about}
                        value={sides[at] ?? ''}
                        onValueChange={(value) =>
                          setSides((before) => ({ ...before, [at]: value }))
                        }
                        xstyle={styles.ways}
                      >
                        {some.map((side, n) => (
                          <label key={n} {...stylex.props(styles.way)}>
                            <RadioGroupItem value={String(n)} />
                            <span>{side.words}</span>
                            <span {...stylex.props(styles.wayFrom)}>{source([side])}</span>
                          </label>
                        ))}
                        <label {...stylex.props(styles.way)}>
                          <RadioGroupItem value={NEITHER} />
                          <span>{m.arrange_neither()}</span>
                        </label>
                      </RadioGroup>
                    </div>
                  </li>
                )
              })}
            </ol>
            {drafts.open.length > 0 && (
              <div {...stylex.props(styles.open)}>
                {m.arrange_open()}
                <ul {...stylex.props(styles.openList)}>
                  {drafts.open.map(({ about, from }, at) => (
                    <li key={at}>
                      <button
                        type="button"
                        onClick={() => look(`o${String(at)}`, [from])}
                        {...stylex.props(styles.openOne, seen === `o${String(at)}` && styles.here)}
                      >
                        <span {...stylex.props(styles.words)}>{about}</span>
                        <span {...stylex.props(styles.wayFrom)}>{source([from])}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <FolioFoot acting label={m.arrange_title()}>
            <FootSpace>
              {waits > 0 ? m.arrange_waits({ count: waits }) : m.arrange_kept()}
            </FootSpace>
            <Button variant="outline" disabled={busy} onClick={onLeave}>
              {m.common_cancel()}
            </Button>
            <Button
              data-testid="arrange-take"
              disabled={busy || waits > 0 || taken.length + chosen.length === 0}
              onClick={() => onTake([...taken, ...chosen])}
            >
              {m.arrange_go()}
            </Button>
          </FolioFoot>
        </section>
      </Columns>
    </section>
  )
}

/** the lines of the file some words are of: those of the paragraphs they stand in */
const linesOf = (
  from: readonly Quote[],
  known: ReadonlyMap<string, Paragraph>,
): readonly string[] => [...new Set(from.flatMap(({ passage }) => known.get(passage)?.lines ?? []))]
