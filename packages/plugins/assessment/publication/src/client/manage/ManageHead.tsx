import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon, EllipsisIcon, PlusIcon } from 'lucide-react'
import { spanWord } from '@qualy/web-runtime/span-words'
import { useWhen } from '@qualy/web-runtime/when'
import { useDocumentNow } from '@qualy/web-runtime'
import { Button } from '@qualy/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { PublicationDetail, PublicationStage, PublicationSummary } from '../api.ts'
import { StateMark } from '../StateMark.tsx'
import { useMoment, useWindowWords } from '../words.ts'
import { RoundStrip } from './RoundStrip.tsx'
import * as m from '#messages'

// The head of the page: which publication is being read, with the others
// behind its name; what it is of and when it is on show; what may be done
// with it, the one next thing beside the rest; and the round under it.

const styles = stylex.create({
  head: { paddingBlock: '4px 10px', paddingInline: 36 },
  headPhone: { paddingBlock: '10px 8px', paddingInline: 16 },
  row: { display: 'flex', minHeight: 36, alignItems: 'flex-start', gap: 12 },
  rowPhone: { minHeight: 44, alignItems: 'center' },
  named: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 16,
    rowGap: 4,
  },
  title: {
    margin: 0,
    minWidth: 0,
    fontSize: 24,
    lineHeight: '36px',
    fontWeight: 600,
    letterSpacing: '-0.02em',
    overflowWrap: 'anywhere',
  },
  titlePhone: { fontSize: 22, lineHeight: '32px' },
  key: {
    display: 'inline-flex',
    maxWidth: 'calc(100% + 10px)',
    alignItems: 'center',
    gap: 8,
    marginInlineStart: -10,
    paddingInline: '10px 8px',
    borderRadius: 9,
    font: 'inherit',
    letterSpacing: 'inherit',
    textAlign: 'start',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  keyOpen: { backgroundColor: tokens.surfaceMuted },
  glyph: { width: 18, height: 18, flexShrink: 0, color: tokens.mutedForeground },
  facts: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 22,
    rowGap: 2,
    margin: 0,
    fontSize: 13,
    lineHeight: '20px',
    fontVariantNumeric: 'tabular-nums',
  },
  factsPhone: { flexDirection: 'column', marginBlockStart: 2 },
  fact: { display: 'flex', gap: 8 },
  factName: { flexShrink: 0, color: tokens.mutedForeground },
  factPhone: { minWidth: 52 },
  factSays: { margin: 0 },
  strong: { fontWeight: 600 },
  acts: { display: 'flex', flexShrink: 0, alignItems: 'center', gap: 12 },
  more: { width: 36, height: 36 },
  morePhone: { width: 44, height: 44, marginInlineEnd: -8 },
  dots: { width: 18, height: 18 },
  // ---- the others ----
  menu: { maxWidth: 'calc(100vw - 24px)', gap: 0, padding: 6 },
  list: { maxHeight: 'min(420px, 60dvh)', overflowY: 'auto', overscrollBehavior: 'contain' },
  one: {
    boxSizing: 'border-box',
    display: 'flex',
    width: '100%',
    minHeight: 60,
    alignItems: 'center',
    gap: 12,
    paddingBlock: 8,
    paddingInline: 12,
    borderRadius: 9,
    textAlign: 'start',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  oneOn: { backgroundColor: { default: tokens.surfaceMuted, ':hover': tokens.surfaceMuted } },
  words: { minWidth: 0, flexGrow: 1 },
  name: { display: 'block', overflowWrap: 'anywhere', fontWeight: 500 },
  about: {
    display: 'block',
    fontSize: 12.5,
    lineHeight: '18px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  end: { flexShrink: 0, textAlign: 'end' },
  state: { display: 'block', fontSize: 13, fontWeight: 500, color: tokens.mutedForeground },
  stateOpen: { color: tokens.successForeground },
  stateDraft: { color: tokens.warningForeground },
  make: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: 42,
    alignItems: 'center',
    gap: 8,
    marginBlockStart: 6,
    paddingInline: 12,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    borderEndStartRadius: 9,
    borderEndEndRadius: 9,
    fontWeight: 500,
    textAlign: 'start',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  plus: { width: 16, height: 16 },
  wide: { width: '100%', height: 46 },
})

export type ManageAsk = 'make' | 'remake' | 'confirm' | 'end' | 'remove' | 'export'

function Choice({
  name,
  all,
  chosen,
  onChoose,
  onMake,
}: {
  name: string
  all: readonly PublicationSummary[]
  chosen: string
  onChoose: (id: string) => void
  onMake: (() => void) | null
}) {
  const [open, setOpen] = useState(false)
  const { moment } = useWhen()
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={m.shown_choose({ name })}
        data-testid="publication-choice"
        {...stylex.props(styles.key, open && styles.keyOpen)}
      >
        <span>{name}</span>
        <ChevronDownIcon aria-hidden {...stylex.props(styles.glyph)} />
      </PopoverTrigger>
      <PopoverContent align="start" width={440} aria-label={m.shown_all()} xstyle={styles.menu}>
        <div {...stylex.props(styles.list)}>
          {all.map((one) => (
            <button
              key={one.id}
              type="button"
              data-testid="publication-row"
              aria-current={one.id === chosen || undefined}
              onClick={() => {
                setOpen(false)
                onChoose(one.id)
              }}
              {...stylex.props(styles.one, one.id === chosen && styles.oneOn)}
            >
              <span {...stylex.props(styles.words)}>
                <span {...stylex.props(styles.name)}>{one.name}</span>
                <span {...stylex.props(styles.about)}>
                  {m.fact_asOfAt({ at: moment(Date.parse(one.asOf)) })}
                </span>
              </span>
              <span {...stylex.props(styles.end)}>
                <span
                  {...stylex.props(
                    styles.state,
                    one.state === 'open' && styles.stateOpen,
                    one.state === 'draft' && styles.stateDraft,
                  )}
                >
                  {m.state({ state: one.state })}
                </span>
                <span {...stylex.props(styles.about)}>{m.units_people({ count: one.people })}</span>
              </span>
            </button>
          ))}
        </div>
        {onMake !== null && (
          <button
            type="button"
            onClick={() => {
              setOpen(false)
              onMake()
            }}
            {...stylex.props(styles.make)}
          >
            <PlusIcon aria-hidden {...stylex.props(styles.plus)} />
            {m.make_title()}
          </button>
        )}
      </PopoverContent>
    </Popover>
  )
}

export function ManageHead({
  publication,
  all,
  stages,
  canMake,
  unsaved,
  onChoose,
  onAsk,
  onWithdraw,
  compact,
}: {
  /** none while the round has none, or the one asked for is still on its way */
  publication: PublicationDetail | undefined
  all: readonly PublicationSummary[]
  stages: readonly PublicationStage[]
  /** an archived round has said all it will */
  canMake: boolean
  /** settings somebody is still at: it cannot be confirmed over them */
  unsaved: boolean
  onChoose: (id: string) => void
  onAsk: (ask: ManageAsk) => void
  onWithdraw: () => void
  compact: boolean
}) {
  const now = useDocumentNow()
  const exact = useMoment()
  const windowOf = useWindowWords()
  const state = publication?.state
  const left =
    publication?.state === 'open' && publication.closesAt !== null
      ? Math.max(0, Date.parse(publication.closesAt) - now)
      : null
  const facts =
    publication === undefined
      ? []
      : [
          { key: 'asOf', name: m.fact_asOfShort(), says: exact(publication.asOf) },
          { key: 'window', name: m.fact_window(), says: windowOf(publication) },
          ...(left === null
            ? []
            : [{ key: 'left', name: m.period_leftShort(), says: spanWord(left) }]),
          ...(compact && publication.seen !== null
            ? [
                {
                  key: 'seen',
                  name: m.fact_seen(),
                  says: m.seen_both({
                    yes: publication.seen,
                    no: publication.people - publication.seen,
                  }),
                },
              ]
            : []),
        ]
  return (
    <header {...stylex.props(styles.head, compact && styles.headPhone)}>
      <div {...stylex.props(styles.row, compact && styles.rowPhone)}>
        <div {...stylex.props(styles.named)}>
          <h1 {...stylex.props(styles.title, compact && styles.titlePhone)}>
            {publication === undefined ? (
              m.manage_title()
            ) : (
              <Choice
                name={publication.name}
                all={all}
                chosen={publication.id}
                onChoose={onChoose}
                onMake={canMake ? () => onAsk('make') : null}
              />
            )}
          </h1>
          {state !== undefined && <StateMark state={state} />}
          {!compact && facts.length > 0 && (
            <dl {...stylex.props(styles.facts)}>
              {facts.map(({ key, name, says }) => (
                <div key={key} {...stylex.props(styles.fact)}>
                  <dt {...stylex.props(styles.factName)}>{name}</dt>
                  <dd {...stylex.props(styles.factSays, key === 'left' && styles.strong)}>
                    {says}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>
        <div {...stylex.props(styles.acts)}>
          {publication !== undefined && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant={compact ? 'ghost' : 'outline'}
                  size="icon"
                  aria-label={m.act_more()}
                  className={stylex.props(compact ? styles.morePhone : styles.more).className}
                >
                  <EllipsisIcon aria-hidden {...stylex.props(styles.dots)} />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {state === 'draft' && canMake && (
                  <DropdownMenuItem onClick={() => onAsk('remake')}>
                    {m.act_remake()}
                  </DropdownMenuItem>
                )}
                {state === 'scheduled' && (
                  <DropdownMenuItem onClick={onWithdraw}>{m.act_withdraw()}</DropdownMenuItem>
                )}
                <DropdownMenuItem onClick={() => onAsk('export')}>
                  {m.export_title()}
                </DropdownMenuItem>
                {state === 'draft' && (
                  <DropdownMenuItem variant="destructive" onClick={() => onAsk('remove')}>
                    {m.act_remove()}
                  </DropdownMenuItem>
                )}
                {state === 'open' && (
                  <DropdownMenuItem variant="destructive" onClick={() => onAsk('end')}>
                    {m.act_end()}
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {!compact && <MainKey state={state} canMake={canMake} unsaved={unsaved} onAsk={onAsk} />}
        </div>
      </div>
      {compact && facts.length > 0 && (
        <dl {...stylex.props(styles.facts, styles.factsPhone)}>
          {facts.map(({ key, name, says }) => (
            <div key={key} {...stylex.props(styles.fact)}>
              <dt {...stylex.props(styles.factName, styles.factPhone)}>{name}</dt>
              <dd {...stylex.props(styles.factSays, key === 'left' && styles.strong)}>{says}</dd>
            </div>
          ))}
        </dl>
      )}
      <RoundStrip
        stages={stages}
        publication={publication}
        others={all.filter(({ id }) => id !== publication?.id)}
        compact={compact}
      />
    </header>
  )
}

/** the one next thing: a draft is confirmed, and past that another is made */
export function MainKey({
  state,
  canMake,
  unsaved,
  onAsk,
  wide = false,
}: {
  state: PublicationSummary['state'] | undefined
  canMake: boolean
  unsaved: boolean
  onAsk: (ask: ManageAsk) => void
  /** across the foot of a phone */
  wide?: boolean
}) {
  const look = wide ? { className: stylex.props(styles.wide).className } : {}
  if (state === 'draft')
    return (
      <Button
        data-testid="publication-to-confirm"
        disabled={unsaved}
        title={unsaved ? m.confirm_unsaved() : undefined}
        onClick={() => onAsk('confirm')}
        {...look}
      >
        {m.act_confirm()}
      </Button>
    )
  if (!canMake) return null
  return (
    <Button
      variant={state === 'open' || state === 'scheduled' ? 'outline' : 'default'}
      data-testid="publication-to-make"
      onClick={() => onAsk('make')}
      {...look}
    >
      {m.make_title()}
    </Button>
  )
}
