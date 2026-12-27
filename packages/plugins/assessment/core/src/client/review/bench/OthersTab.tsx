import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon, SearchIcon } from 'lucide-react'
import { useLoadFailure } from '@qualy/web-runtime'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { Input } from '@qualy/ui/input'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { OutlineRows } from '@qualy/ui/outline'
import { OTHER_ORDERS, type OtherOrder, type OtherState } from '../../../review/other-states.ts'
import { useWhen } from '@qualy/web-runtime/when'
import { ClaimRing } from '../../claims/ClaimRing.tsx'
import type { ClaimState } from '../../claims/model.ts'
import { partWord, points, titleOf } from '../../claims/words.ts'
import { useFind } from '@qualy/web-table/use-find'
import type { OtherClaimDto } from '../dto.ts'
import { OTHER_STATE_WORD } from './other-words.ts'
import type { Others } from './use-others.ts'
import * as m from '#messages'

// Everything else this person handed in, here and in earlier rounds, for the
// reader to see whether one of them is the same activity again. Whether it is
// is theirs to say: the list only puts what stands closest first, and says
// where the very same file came with both.

const styles = stylex.create({
  bar: {
    position: 'sticky',
    insetBlockStart: 0,
    zIndex: 3,
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    marginInline: -8,
    paddingBlockStart: 10,
    paddingBlockEnd: 8,
    paddingInline: 8,
    backgroundColor: 'var(--bench-side-ground)',
  },
  find: { flexGrow: 1, flexShrink: 1, flexBasis: '0%', minWidth: 0 },
  input: { height: { default: 34, [breakpoints.phone]: 44 }, fontSize: 13.5 },
  glyph: { width: 14, height: 14 },
  narrows: {
    display: 'flex',
    flexBasis: '100%',
    alignItems: 'center',
    gap: 8,
    marginBlockStart: -4,
  },
  key: {
    height: { default: 30, [breakpoints.phone]: 44 },
    minWidth: 0,
    flexShrink: 1,
    gap: 4,
    paddingInline: 8,
    fontSize: 13,
    fontWeight: 400,
    color: tokens.surfaceMutedForeground,
  },
  keyOn: { fontWeight: 600, color: tokens.foreground },
  // its words stand under the edge of the search, and the arrow under its end
  keyFirst: { marginInlineStart: -8 },
  keyLast: { flexShrink: 0, marginInlineStart: 'auto', marginInlineEnd: -8 },
  keyName: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  keyGlyph: { width: 13, height: 13, flexShrink: 0, color: tokens.mutedForeground },
  menu: { maxWidth: 'min(360px, calc(100vw - 24px))' },
  choice: { display: 'flex', width: '100%', minWidth: 0, alignItems: 'baseline', gap: 16 },
  choiceName: { minWidth: 0, overflowWrap: 'anywhere', textWrap: 'pretty' },
  choiceMany: {
    marginInlineStart: 'auto',
    fontSize: 12.5,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  row: {
    display: 'flex',
    boxSizing: 'border-box',
    width: 'calc(100% + 24px)',
    marginInline: -12,
    alignItems: 'flex-start',
    gap: 10,
    paddingBlock: 9,
    paddingInline: 12,
    borderRadius: 10,
    textAlign: 'start',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  same: {
    backgroundColor: {
      default: `color-mix(in oklab, ${tokens.warning} 8%, transparent)`,
      ':hover': `color-mix(in oklab, ${tokens.warning} 14%, transparent)`,
    },
  },
  open: { backgroundColor: { default: tokens.surfaceMuted, ':hover': tokens.surfaceMuted } },
  ring: { marginBlockStart: 3 },
  words: { minWidth: 0, flexGrow: 1 },
  line: { display: 'flex', alignItems: 'baseline', gap: 10 },
  title: {
    minWidth: 0,
    fontSize: { default: 13.5, [breakpoints.phone]: 15 },
    lineHeight: '21px',
    fontWeight: 500,
    textWrap: 'pretty',
    overflowWrap: 'anywhere',
  },
  state: { flexShrink: 0, marginInlineStart: 'auto', fontSize: 13 },
  under: {
    display: 'flex',
    alignItems: 'baseline',
    gap: 10,
    fontSize: { default: 12.5, [breakpoints.phone]: 13.5 },
    lineHeight: '19px',
    color: tokens.mutedForeground,
  },
  facts: { display: 'flex', minWidth: 0, flexWrap: 'wrap', columnGap: 9 },
  fact: { color: tokens.foreground },
  at: { flexShrink: 0, marginInlineStart: 'auto', fontVariantNumeric: 'tabular-nums' },
  tag: {
    display: 'inline-block',
    marginBlockStart: 5,
    paddingInline: 7,
    borderRadius: 5,
    fontSize: 12,
    lineHeight: '20px',
    fontWeight: 500,
    color: tokens.warningForeground,
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 20%, transparent)`,
  },
  none: { margin: 0, paddingBlock: 20, color: tokens.mutedForeground },
  more: { marginBlock: 8, marginInlineStart: -10 },
})

const RING: Readonly<Record<OtherState, ClaimState>> = {
  asked: 'todo',
  returned: 'todo',
  review: 'review',
  refused: 'refused',
  settled: 'settled',
}

function Row({ claim, open, onOpen }: { claim: OtherClaimDto; open: boolean; onOpen: () => void }) {
  const when = useWhen()
  return (
    <button
      type="button"
      data-testid="other-claim"
      data-entry={claim.entryId}
      aria-current={open || undefined}
      onClick={onOpen}
      {...stylex.props(styles.row, claim.sameFile && styles.same, open && styles.open)}
    >
      <ClaimRing state={RING[claim.state]} course={claim} size={16} xstyle={styles.ring} />
      <span {...stylex.props(styles.words)}>
        <span {...stylex.props(styles.line)}>
          <span {...stylex.props(styles.title)}>{titleOf(claim.name, claim.itemTitle)}</span>
          <span {...stylex.props(styles.state)}>
            {claim.worth === null
              ? OTHER_STATE_WORD[claim.state]()
              : m.entries_points({ value: points(claim.worth) })}
          </span>
        </span>
        <span {...stylex.props(styles.under)}>
          <span {...stylex.props(styles.facts)}>
            {claim.name.length > 0 && <span>{claim.itemTitle}</span>}
            {claim.telling.map((part, index) => (
              <span key={index} {...stylex.props(styles.fact)}>
                {partWord(part)}
              </span>
            ))}
          </span>
          <span {...stylex.props(styles.at)}>{when.day(Date.parse(claim.submittedAt))}</span>
        </span>
        {claim.batch !== null && <span {...stylex.props(styles.under)}>{claim.batch.name}</span>}
        {claim.sameFile && <span {...stylex.props(styles.tag)}>{m.bench_sameFile()}</span>}
      </span>
    </button>
  )
}

/** no round holds every one of them, so none is what they all are chosen by */
const EVERY = ''

function OrderMenu({ others }: { others: Others }) {
  const name = { near: m.bench_orderNear, latest: m.bench_orderLatest }
  return (
    <DropdownMenu align="end">
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          aria-label={m.bench_orderBy({ order: name[others.order]() })}
          data-testid="others-order"
          className={stylex.props(styles.key, styles.keyLast).className}
        >
          <span {...stylex.props(styles.keyName)}>{name[others.order]()}</span>
          <ChevronDownIcon aria-hidden {...stylex.props(styles.keyGlyph)} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuRadioGroup
          value={others.order}
          onValueChange={(order) => others.setOrder(order as OtherOrder)}
        >
          {OTHER_ORDERS.map((order) => (
            <DropdownMenuRadioItem key={order} value={order}>
              {name[order]()}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function RoundMenu({ others }: { others: Others }) {
  const { batches, batchId } = others
  const here = batches.find(({ id }) => id === batchId)
  const line = (name: string, many: number) => (
    <span {...stylex.props(styles.choice)}>
      <span {...stylex.props(styles.choiceName)}>{name}</span>
      <span {...stylex.props(styles.choiceMany)}>{many}</span>
    </span>
  )
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          title={here?.name}
          data-testid="others-round"
          className={
            stylex.props(styles.key, styles.keyFirst, here !== undefined && styles.keyOn).className
          }
        >
          <span {...stylex.props(styles.keyName)}>{here?.name ?? m.bench_everyRound()}</span>
          <ChevronDownIcon aria-hidden {...stylex.props(styles.keyGlyph)} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className={stylex.props(styles.menu).className}>
        <DropdownMenuRadioGroup
          value={batchId ?? EVERY}
          onValueChange={(id) => others.setBatchId(id === EVERY ? null : id)}
        >
          <DropdownMenuRadioItem value={EVERY}>
            {line(m.bench_everyRound(), others.all)}
          </DropdownMenuRadioItem>
          {batches.map(({ id, name, many }) => (
            <DropdownMenuRadioItem key={id} value={id}>
              {line(name, many)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function OthersTab({
  others,
  openId,
  onOpen,
}: {
  others: Others
  /** the one that stands open beside the papers */
  openId: string | null
  onOpen: (entryId: string) => void
}) {
  const failures = useLoadFailure()
  const { list, all } = others
  const find = useFind(others.search, others.setSearch)
  return (
    <div data-testid="bench-others">
      {all > 0 && (
        <div {...stylex.props(styles.bar)}>
          <Input
            type="search"
            aria-label={m.bench_findOthers()}
            placeholder={m.bench_findOthers()}
            lead={<SearchIcon aria-hidden {...stylex.props(styles.glyph)} />}
            wrapperXstyle={styles.find}
            className={stylex.props(styles.input).className}
            {...find}
          />
          {others.batches.length > 1 ? (
            <div {...stylex.props(styles.narrows)}>
              <RoundMenu others={others} />
              <OrderMenu others={others} />
            </div>
          ) : (
            all > 1 && <OrderMenu others={others} />
          )}
        </div>
      )}
      <AsyncSection
        pending={list.isPending && !list.isError}
        error={list.isError && list.data === undefined ? failures.of(list.error) : null}
        retrying={list.isFetching}
        headingLevel={3}
        loadingLabel={commonMessages.state_loading()}
        retryLabel={commonMessages.action_retry()}
        onRetry={() => void list.refetch()}
        skeleton={<OutlineRows rows={5} lead="ring" />}
      >
        {others.items.map((claim) => (
          <Row
            key={claim.entryId}
            claim={claim}
            open={claim.entryId === openId}
            onOpen={() => onOpen(claim.entryId)}
          />
        ))}
        {others.items.length === 0 && (
          <p role="status" {...stylex.props(styles.none)}>
            {(all === 0 ? m.bench_othersNone : m.bench_othersNoMatch)()}
          </p>
        )}
        {list.hasNextPage && (
          <Button
            variant="ghost"
            disabled={list.isFetchingNextPage}
            onClick={() => void list.fetchNextPage()}
            className={stylex.props(styles.more).className}
          >
            {m.bench_othersMore()}
          </Button>
        )}
      </AsyncSection>
    </div>
  )
}
