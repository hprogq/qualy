import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon, SearchIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { SearchField } from '@qualy/ui/search-field'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { questionsIn } from '../contents/question-tree.ts'
import { administrativeItemsOf } from '../entry/model.ts'
import type { Office } from './use-office.ts'
import * as m from '#messages'

// Which question is recorded on, to be chosen where that is not plain yet or
// turned to another one.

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
  none: { margin: 0, padding: 14, fontSize: 13, color: tokens.mutedForeground },
})

export function QuestionChoice({
  work: { items, tree },
  itemId,
  onChoose,
}: {
  work: Pick<Office, 'items' | 'tree'>
  itemId: string | null
  onChoose: (itemId: string) => void
}) {
  const [open, setOpen] = useState(itemId === null)
  const [words, setWords] = useState('')
  const all = administrativeItemsOf(items)
  const sought = words.trim().toLowerCase()
  const listed = all.filter(({ title }) => title.toLowerCase().includes(sought))
  const chosen = all.find(({ id }) => id === itemId)
  // told by the heading it is under in the contents
  const under = new Map(
    tree.tops.flatMap((top) => questionsIn(top).map(({ id }) => [id, top.name] as const)),
  )
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          aria-label={m.office_chooseQuestion()}
          className={stylex.props(styles.key).className}
        >
          <span {...stylex.props(styles.words)}>{chosen?.title ?? m.office_chooseQuestion()}</span>
          <ChevronDownIcon aria-hidden {...stylex.props(styles.glyph)} />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        aria-label={m.office_chooseQuestion()}
        align="start"
        width={320}
        fitViewport
        xstyle={styles.window}
      >
        <div {...stylex.props(styles.find)}>
          <SearchField
            aria-label={m.office_findQuestion()}
            placeholder={m.office_findQuestion()}
            lead={<SearchIcon aria-hidden {...stylex.props(styles.findGlyph)} />}
            input={{ value: words, onChange: (event) => setWords(event.currentTarget.value) }}
          />
        </div>
        <div {...stylex.props(styles.list)}>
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
              onClick={() => {
                setOpen(false)
                setWords('')
                if (item.id !== itemId) onChoose(item.id)
              }}
              {...stylex.props(styles.line, item.id === itemId && styles.lineOn)}
            >
              <span {...stylex.props(styles.words)}>{item.title}</span>
              <span {...stylex.props(styles.group)}>{under.get(item.id)}</span>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}
