import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon, ChevronRightIcon, SearchIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { SearchField } from '@qualy/ui/search-field'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { questionsIn } from '../contents/question-tree.ts'
import { administrativeItemsOf, type ItemDto } from '../entry/model.ts'
import type { Office } from './use-office.ts'
import * as m from '#messages'

// Which question is recorded on. Until there is one the window is the list of
// them; after that a key in its head turns it to another.

/** a list this short needs no field to find anything in it */
const SEEN_AT_ONCE = 8

const styles = stylex.create({
  key: {
    maxWidth: { default: 260, [breakpoints.phone]: '100%' },
    minWidth: 0,
    height: { default: 36, [breakpoints.phone]: 44 },
    gap: 7,
  },
  words: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  glyph: { width: 14, height: 14, flexShrink: 0, color: tokens.mutedForeground },
  findGlyph: { width: 15, height: 15 },
  window: { gap: 0, padding: 0, overflow: 'hidden' },
  find: {
    padding: 8,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  list: { maxHeight: 340, overflowY: 'auto', overscrollBehavior: 'contain', padding: 6 },
  line: {
    display: 'flex',
    width: '100%',
    minHeight: { default: 36, [breakpoints.phone]: 46 },
    alignItems: 'center',
    gap: 10,
    paddingInline: 10,
    borderRadius: 7,
    textAlign: 'start',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  lineOn: { fontWeight: 600, backgroundColor: tokens.selectedSurface },
  group: {
    marginInlineStart: 'auto',
    flexShrink: 0,
    maxWidth: '45%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
  wanted: { fontWeight: 500, color: tokens.foreground },
  // ---- the whole window ----
  findWide: {
    boxSizing: 'border-box',
    width: '100%',
    maxWidth: 680,
    marginInline: 'auto',
    paddingInline: { default: 20, [breakpoints.phone]: 16 },
    borderBlockEndWidth: 0,
  },
  listWide: {
    boxSizing: 'border-box',
    width: '100%',
    maxWidth: 680,
    maxHeight: 'none',
    minHeight: 0,
    flexGrow: 1,
    marginInline: 'auto',
    paddingInline: { default: 12, [breakpoints.phone]: 4 },
  },
  lineWide: { minHeight: 60, gap: 14, paddingInline: 12, borderRadius: 10, fontSize: 15 },
  told: { display: 'flex', minWidth: 0, flexGrow: 1, flexDirection: 'column' },
  about: {
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
  none: { margin: 0, padding: 14, fontSize: 13, color: tokens.mutedForeground },
})

/** the questions there are to record on, and the field that finds one of them */
export function QuestionList({
  work: { items, tree, recorded, contents },
  itemId,
  onChoose,
  wide = false,
}: {
  work: Pick<Office, 'items' | 'tree' | 'recorded' | 'contents'>
  itemId: string | null
  onChoose: (itemId: string) => void
  /** it is all there is in the window, and says of each how far it has come */
  wide?: boolean
}) {
  const [words, setWords] = useState('')
  const all = administrativeItemsOf(items)
  const sought = words.trim().toLowerCase()
  const listed = all.filter(({ title }) => title.toLowerCase().includes(sought))
  const people = contents.data?.people
  // told by the heading it is under in the contents
  const under = new Map(
    tree.tops.flatMap((top) => questionsIn(top).map(({ id }) => [id, top.name] as const)),
  )
  const line = (item: ItemDto) => {
    const group = under.get(item.id)
    const many = recorded.get(item.id) ?? 0
    return wide ? (
      <>
        <span {...stylex.props(styles.told)}>
          <span {...stylex.props(styles.words)}>{item.title}</span>
          {group !== undefined && <span {...stylex.props(styles.about)}>{group}</span>}
        </span>
        {people !== undefined && (
          <span {...stylex.props(styles.group, many < people && styles.wanted)}>
            {many < people
              ? m.office_handOpen({ count: people - many })
              : m.office_handAll({ count: people })}
          </span>
        )}
        <ChevronRightIcon aria-hidden {...stylex.props(styles.glyph)} />
      </>
    ) : (
      <>
        <span {...stylex.props(styles.words)}>{item.title}</span>
        <span {...stylex.props(styles.group)}>{group}</span>
      </>
    )
  }
  return (
    <>
      {/* a handful is seen at once */}
      {(!wide || all.length > SEEN_AT_ONCE) && (
        <div {...stylex.props(styles.find, wide && styles.findWide)}>
          <SearchField
            aria-label={m.office_findQuestion()}
            placeholder={m.office_findQuestion()}
            lead={<SearchIcon aria-hidden {...stylex.props(styles.findGlyph)} />}
            input={{ value: words, onChange: (event) => setWords(event.currentTarget.value) }}
          />
        </div>
      )}
      <div
        role="group"
        aria-label={m.office_chooseQuestion()}
        {...stylex.props(styles.list, wide && styles.listWide)}
      >
        {listed.length === 0 && (
          <p {...stylex.props(styles.none)}>
            {all.length === 0 ? m.office_noQuestions() : m.office_noQuestion()}
          </p>
        )}
        {listed.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={item.id === itemId}
            onClick={() => onChoose(item.id)}
            {...stylex.props(
              styles.line,
              wide && styles.lineWide,
              item.id === itemId && styles.lineOn,
            )}
          >
            {line(item)}
          </button>
        ))}
      </div>
    </>
  )
}

/** the question it is about, and the way to another */
export function QuestionChoice({
  work,
  itemId,
  onChoose,
  onAsk,
}: {
  work: Pick<Office, 'items' | 'tree' | 'recorded' | 'contents'>
  itemId: string
  onChoose: (itemId: string) => void
  /** where a small window has no room to open, the whole of this one asks */
  onAsk?: (() => void) | undefined
}) {
  const [open, setOpen] = useState(false)
  const chosen = work.items.find(({ id }) => id === itemId)
  const key = (
    <Button
      variant="outline"
      aria-label={m.office_chooseQuestion()}
      {...(onAsk === undefined ? {} : { onClick: onAsk })}
      className={stylex.props(styles.key).className}
    >
      <span {...stylex.props(styles.words)}>{chosen?.title ?? m.office_chooseQuestion()}</span>
      <ChevronDownIcon aria-hidden {...stylex.props(styles.glyph)} />
    </Button>
  )
  if (onAsk !== undefined) return key
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{key}</PopoverTrigger>
      <PopoverContent
        aria-label={m.office_chooseQuestion()}
        align="start"
        width={320}
        fitViewport
        xstyle={styles.window}
      >
        <QuestionList
          work={work}
          itemId={itemId}
          onChoose={(next) => {
            setOpen(false)
            if (next !== itemId) onChoose(next)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}
