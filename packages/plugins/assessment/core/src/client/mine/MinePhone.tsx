import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'
import { usePageQueryState, usePageQueryUpdate } from '@qualy/web-runtime'
import { Button } from '@qualy/ui/button'
import { FolioFoot, FolioSheet } from '@qualy/ui/folio'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { FreshDot } from '../claims/ClaimName.tsx'
import { type ListedState, pathOf } from '../claims/model.ts'
import { useClaimHand } from '../claims/own/hand.ts'
import { points } from '../claims/words.ts'
import { ItemNeeds } from './ItemNeeds.tsx'
import { LogPanel, LogTools } from './LogPanel.tsx'
import { mayBegin } from './choices.ts'
import { dots } from './dots.ts'
import { heldWord, LOG, shareOf } from './figures.ts'
import { FindClaims, FreshKey, Lists, ScoreNotice } from './ListParts.tsx'
import { countedOf } from './list-query.ts'
import { NewClaim } from './NewClaim.tsx'
import { usePhonePlace } from './phone-place.ts'
import { StateStrip } from './StateStrip.tsx'
import { filedOn, type TreeItem, type TreeSection } from './tree.ts'
import type { MineView } from './view.ts'
import { Until } from '../times/Until.tsx'
import * as m from '#messages'

// The same page in the hand. Everything, the questions and the record of what
// was done are three faces of one page; a question is a page of its own over
// them, with the way to file on it where the thumb is.

const styles = stylex.create({
  // the room of the page, in which the list and a question scroll each by itself
  room: {
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
  },
  head: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    paddingBlockStart: 16,
    paddingInline: layout.pageGutter,
  },
  title: {
    minWidth: 0,
    margin: 0,
    marginInlineEnd: 'auto',
    fontSize: 22,
    lineHeight: '30px',
    fontWeight: 600,
    letterSpacing: '-0.015em',
  },
  tools: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    paddingBlockStart: 14,
    paddingInline: layout.pageGutter,
  },
  // whatever little it holds, it leaves the way to file at the foot of the screen
  body: { flexGrow: 1, paddingInline: layout.pageGutter, paddingBlockEnd: 32 },
  // ---- the questions ----
  section: { marginBlockStart: 20 },
  sectionHead: {
    display: 'block',
    width: '100%',
    minHeight: 48,
    paddingBlockStart: 4,
    paddingBlockEnd: 8,
    paddingInline: layout.pageGutter,
    textAlign: 'start',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  sectionWords: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 15, lineHeight: '23px' },
  sectionName: { minWidth: 0, fontWeight: 600, textWrap: 'pretty' },
  figure: {
    flexShrink: 0,
    marginInlineStart: 'auto',
    fontSize: 14,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  got: { fontWeight: 600, color: tokens.foreground },
  glyph: {
    width: 15,
    height: 15,
    flexShrink: 0,
    color: tokens.mutedForeground,
    transitionProperty: { default: 'transform', '@media (prefers-reduced-motion: reduce)': 'none' },
    transitionDuration: '160ms',
  },
  shut: { transform: 'rotate(-90deg)' },
  turned: { transform: 'rotate(180deg)' },
  gauge: {
    display: 'block',
    height: 4,
    marginBlockStart: 6,
    borderRadius: 2,
    overflow: 'hidden',
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 10%, transparent)`,
  },
  gaugeFull: { display: 'block', height: '100%', backgroundColor: tokens.foreground },
  line: {
    display: 'flex',
    width: '100%',
    minHeight: 48,
    alignItems: 'stretch',
    paddingInlineStart: layout.pageGutter,
    paddingInlineEnd: 12,
    fontSize: 15,
    lineHeight: '22px',
    textAlign: 'start',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  part: {
    display: 'flex',
    minHeight: 40,
    alignItems: 'stretch',
    paddingInline: layout.pageGutter,
    fontSize: 13.5,
    lineHeight: '19px',
    color: tokens.mutedForeground,
  },
  rule: {
    flexShrink: 0,
    boxSizing: 'border-box',
    width: 14,
    borderInlineStartWidth: 1,
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: `color-mix(in oklab, ${tokens.foreground} 14%, transparent)`,
  },
  words: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    alignItems: 'center',
    gap: 8,
    paddingBlock: 6,
  },
  wrap: { minWidth: 0, textWrap: 'pretty', overflowWrap: 'anywhere' },
  partName: { fontWeight: 500, color: tokens.surfaceMutedForeground },
  tag: {
    flexShrink: 0,
    paddingInline: 6,
    borderRadius: 5,
    fontSize: 12,
    lineHeight: '20px',
    color: tokens.foreground,
    backgroundColor: tokens.surfaceMuted,
  },
  dots: { display: 'flex', flexShrink: 0, gap: 4, marginInlineStart: 'auto' },
  dot: {
    boxSizing: 'border-box',
    width: 9,
    height: 9,
    borderRadius: 5,
    borderWidth: 1.5,
    borderStyle: 'solid',
    borderColor: 'transparent',
  },
  into: { width: 17, height: 17, flexShrink: 0, color: tokens.mutedForeground },
  away: {
    display: 'flex',
    minHeight: 44,
    alignItems: 'center',
    gap: 6,
    paddingInline: layout.pageGutter,
    fontSize: 14,
    color: tokens.mutedForeground,
  },
  // ---- one question ----
  back: {
    display: 'inline-flex',
    minHeight: 44,
    alignItems: 'center',
    gap: 4,
    paddingInlineStart: 8,
    paddingInlineEnd: 12,
    fontSize: 14,
    color: tokens.surfaceMutedForeground,
  },
  backGlyph: { width: 18, height: 18 },
  item: { paddingInline: layout.pageGutter },
  path: { fontSize: 13, lineHeight: '19px', color: tokens.mutedForeground, textWrap: 'pretty' },
  itemTitle: {
    margin: 0,
    marginBlockEnd: 12,
    fontSize: 22,
    lineHeight: '30px',
    fontWeight: 600,
    letterSpacing: '-0.015em',
    textWrap: 'pretty',
    outline: 'none',
  },
  needs: {
    paddingBlock: 16,
    paddingInline: 16,
    borderRadius: tokens.radiusLg,
    backgroundColor: tokens.surface,
    boxShadow: tokens.elevation1,
  },
  file: { height: 46, width: '100%' },
})

const FACES = ['all', 'items', LOG] as const
type Face = (typeof FACES)[number]
const FACE_WORD: Readonly<Record<Face, () => string>> = {
  all: m.mine_all,
  items: m.mine_items,
  [LOG]: m.mine_log,
}

/** which headings the reader turned from how they first stand, kept while a question is open */
interface Folds {
  readonly turned: ReadonlySet<string>
  readonly turn: (id: string) => void
}

export function MinePhone(view: MineView) {
  const { item } = view
  const navigate = useNavigate()
  const update = usePageQueryUpdate()
  const place = usePhonePlace(item?.id ?? null)
  const [turned, setTurned] = useState<ReadonlySet<string>>(new Set())
  const folds: Folds = {
    turned,
    turn: (id) => {
      const next = new Set(turned)
      if (!next.delete(id)) next.add(id)
      setTurned(next)
    },
  }
  // a question the list opened is a step to come back from; one a link opened
  // has some other page behind it, and gives way to the list in its place
  const stepped = useRef(false)
  useEffect(() => {
    if (item === null) stepped.current = false
  }, [item])
  return (
    <div ref={place.room} {...stylex.props(styles.room)}>
      {item === null ? (
        <Whole
          {...view}
          folds={folds}
          onItem={(id) => {
            place.leave(id)
            stepped.current = true
            update({ open: id }, { history: 'push' })
          }}
        />
      ) : (
        <One
          {...view}
          item={item}
          onBack={() => {
            if (stepped.current) void navigate(-1)
            else update({ open: '', face: 'items' }, { history: 'replace' })
          }}
        />
      )}
    </div>
  )
}

function Whole({
  own,
  sections,
  scope,
  item,
  here,
  parts,
  query,
  asked,
  onLogged,
  folds,
  onItem,
}: MineView & { folds: Folds; onItem: (id: string) => void }) {
  const [face, setFace] = usePageQueryState('face')
  const update = usePageQueryUpdate()
  const hand = useClaimHand()
  const at: Face = scope === LOG ? LOG : face === 'items' ? 'items' : 'all'
  const listed = own.claims.filter((claim) => claim.state !== 'gone')
  return (
    <FolioSheet label={m.entry_tab()}>
      <div {...stylex.props(styles.head)}>
        <h1 {...stylex.props(styles.title)}>{m.entry_tab()}</h1>
        {mayBegin(own, sections) && <NewClaim own={own} sections={sections} />}
      </div>
      <div {...stylex.props(styles.tools)}>
        <ToggleGroup
          aria-label={m.entry_tab()}
          fill
          size="touch"
          value={at}
          onValueChange={(next) => {
            if (next === LOG) update({ open: LOG, face: '' })
            else if (scope === LOG) update({ open: '', face: next === 'items' ? 'items' : '' })
            else setFace(next === 'items' ? 'items' : '')
          }}
        >
          {FACES.map((one) => (
            <ToggleGroupItem key={one} value={one}>
              {FACE_WORD[one]()}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {at === 'all' && (
          <>
            <Until batchId={own.batch.id} code="assessment.entry.submit" />
            <FindClaims query={query} />
            <div>
              <FreshKey query={query} many={own.claims.filter((claim) => claim.fresh).length} />
            </div>
            <StateStrip
              counted={countedOf(listed)}
              closed={own.closed}
              only={query.only}
              onOnly={query.setOnly}
              onOpen={hand.open}
            />
          </>
        )}
        {at === LOG && <LogTools own={own} asked={asked} />}
      </div>
      {at !== LOG && <ScoreNotice own={own} />}
      {at === 'items' ? (
        <Questions sections={sections} folds={folds} onItem={onItem} />
      ) : (
        <div data-testid="mine-body" {...stylex.props(styles.body)}>
          {at === LOG ? (
            <LogPanel own={own} asked={asked} onRows={onLogged} />
          ) : (
            <Lists own={own} item={item} here={here} parts={parts} query={query} />
          )}
        </div>
      )}
    </FolioSheet>
  )
}

/** the round's questions, each the way into its own page */
function Questions({
  sections,
  folds,
  onItem,
}: {
  sections: readonly TreeSection[]
  folds: Folds
  onItem: (id: string) => void
}) {
  return (
    <nav aria-label={m.mine_contents()} {...stylex.props(styles.body)} style={{ paddingInline: 0 }}>
      {sections.map((section) => (
        <Section key={section.id ?? 'loose'} section={section} folds={folds} onItem={onItem} />
      ))}
    </nav>
  )
}

const rules = (depth: number) =>
  Array.from({ length: depth }, (_, level) => (
    <span key={level} aria-hidden {...stylex.props(styles.rule)} />
  ))

function Section({
  section,
  folds,
  onItem,
}: {
  section: TreeSection
  folds: Folds
  onItem: (id: string) => void
}) {
  const id = section.id ?? 'loose'
  const shut = folds.turned.has(id)
  const away = !folds.turned.has(`${id}:others`)
  const share = shareOf(section.got, section.cap)
  const line = (one: TreeItem, depth: number) => (
    <button
      key={one.item.id}
      type="button"
      data-line={one.item.id}
      onClick={() => onItem(one.item.id)}
      {...stylex.props(styles.line)}
    >
      {rules(depth)}
      <span {...stylex.props(styles.words)}>
        <span {...stylex.props(styles.wrap)}>
          {one.item.title}
          {one.claims.some((claim) => claim.fresh) && <FreshDot />}
        </span>
        {one.item.status === 'voided' ? (
          <span {...stylex.props(styles.figure)}>{m.items_statusVoided()}</span>
        ) : (
          <span aria-hidden {...stylex.props(styles.dots)}>
            {one.claims.slice(0, 9).map((claim) => (
              <span
                key={claim.id}
                {...stylex.props(styles.dot, dots[claim.state as ListedState])}
              />
            ))}
          </span>
        )}
        <ChevronRightIcon aria-hidden {...stylex.props(styles.into)} />
      </span>
    </button>
  )
  const lines = (
    <>
      {section.lines.map((one) =>
        one.kind === 'item' ? (
          line(one, one.depth)
        ) : (
          <div key={one.id} {...stylex.props(styles.part)}>
            {rules(one.depth)}
            <span {...stylex.props(styles.words)}>
              <span {...stylex.props(styles.wrap, styles.partName)}>{one.name}</span>
              {one.full && <span {...stylex.props(styles.tag)}>{m.mine_full()}</span>}
              <span {...stylex.props(styles.figure)}>{heldWord(one.got, one.cap)}</span>
            </span>
          </div>
        ),
      )}
      {section.others.length > 0 && (
        <button
          type="button"
          aria-expanded={!away}
          onClick={() => folds.turn(`${id}:others`)}
          {...stylex.props(styles.away)}
        >
          {m.mine_notFiled()}
          <span>{section.others.length}</span>
          <ChevronDownIcon aria-hidden {...stylex.props(styles.glyph, !away && styles.turned)} />
        </button>
      )}
      {!away && section.others.map((one) => line(one, 0))}
    </>
  )
  if (section.id === null) return <section {...stylex.props(styles.section)}>{lines}</section>
  return (
    <section {...stylex.props(styles.section)}>
      <button
        type="button"
        aria-expanded={!shut}
        onClick={() => folds.turn(id)}
        {...stylex.props(styles.sectionHead)}
      >
        <span {...stylex.props(styles.sectionWords)}>
          <span {...stylex.props(styles.sectionName)}>{section.name}</span>
          <ChevronDownIcon aria-hidden {...stylex.props(styles.glyph, shut && styles.shut)} />
          {section.got !== null && (
            <span {...stylex.props(styles.figure)}>
              {section.cap !== null && Number(section.cap) === 0 ? (
                m.mine_worthless()
              ) : (
                <>
                  <span {...stylex.props(styles.got)}>{points(section.got)}</span>
                  {section.cap !== null && m.mine_outOf({ cap: points(section.cap) })}
                </>
              )}
            </span>
          )}
        </span>
        {share !== undefined && (
          <span aria-hidden {...stylex.props(styles.gauge)}>
            <span
              {...stylex.props(styles.gaugeFull)}
              style={{ width: `${String(Math.max(0, Math.min(1, share)) * 100)}%` }}
            />
          </span>
        )}
      </button>
      {!shut && lines}
    </section>
  )
}

/** one question: its requirements in short, the claims on it, and the key that files another */
function One({
  own,
  item,
  here,
  parts,
  query,
  onBack,
}: MineView & { item: NonNullable<MineView['item']>; onBack: () => void }) {
  const hand = useClaimHand()
  const files =
    !own.closed &&
    filedOn(item) &&
    own.gates.get(item.id)?.create.state === 'available' &&
    (item.maxEntries === null ||
      here.filter((claim) => claim.state !== 'gone').length < item.maxEntries)
  return (
    <FolioSheet label={item.title}>
      <button type="button" onClick={onBack} {...stylex.props(styles.back)}>
        <ChevronLeftIcon aria-hidden {...stylex.props(styles.backGlyph)} />
        {m.mine_items()}
      </button>
      <div {...stylex.props(styles.item)}>
        <div {...stylex.props(styles.path)}>{pathOf(item, own.groups).join(' / ')}</div>
        <h1 tabIndex={-1} {...stylex.props(styles.itemTitle)}>
          {item.title}
        </h1>
        <div {...stylex.props(styles.needs)}>
          <ItemNeeds own={own} item={item} folded />
        </div>
      </div>
      <ScoreNotice own={own} />
      <div data-testid="mine-body" {...stylex.props(styles.body)}>
        <Lists own={own} item={item} here={here} parts={parts} query={query} />
      </div>
      {files && (
        <FolioFoot>
          <Button
            data-testid="file-claim"
            disabled={hand.busy}
            onClick={() => hand.file(item)}
            className={stylex.props(styles.file).className}
          >
            {(item.itemType === 'declaration' ? m.entry_declare : m.mine_new)()}
          </Button>
        </FolioFoot>
      )}
    </FolioSheet>
  )
}
