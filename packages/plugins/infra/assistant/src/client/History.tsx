import { useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import * as stylex from '@stylexjs/stylex'
import { EllipsisIcon, PencilIcon, SearchIcon, Trash2Icon } from 'lucide-react'
import { ConfirmDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { SearchField } from '@qualy/ui/search-field'
import { Skeleton } from '@qualy/ui/skeleton'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import { useSettled } from '@qualy/ui/use-settled'
import { cursorPages, useApi, useApiQuery, useRunApi } from '@qualy/web-runtime'
import * as m from '#messages'
import { client } from './api.ts'
import { IconAct } from './controls.tsx'
import { shared } from './shared.styles.ts'
import { useTalk } from './talk.ts'
import { TitleEdit } from './TitleEdit.tsx'

const s = stylex.create({
  // in a hand it takes the place of the conversation; at a desk it hangs from
  // the title, and scrolls by itself
  sheet: { gap: 4, paddingBlockEnd: 12 },
  hang: { display: 'flex', minHeight: 0, flexDirection: 'column', gap: 8 },
  list: {
    marginInline: { default: -6, [breakpoints.phone]: -8 },
    maxHeight: { default: 'min(440px, 56dvh)', [breakpoints.phone]: 'none' },
    minHeight: { default: 120, [breakpoints.phone]: 0 },
    overflowY: { default: 'auto', [breakpoints.phone]: 'visible' },
    overscrollBehavior: 'contain',
    scrollbarWidth: 'thin',
  },
  day: {
    margin: 0,
    paddingBlock: '10px 3px',
    paddingInline: { default: 10, [breakpoints.phone]: 10 },
    fontSize: { default: 12, [breakpoints.phone]: 13 },
    lineHeight: '18px',
    fontWeight: 400,
    color: t.mutedForeground,
  },
  days: { margin: 0, padding: 0, listStyleType: 'none' },
  one: {
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
    borderRadius: { default: 8, [breakpoints.phone]: 10 },
    backgroundColor: {
      default: 'transparent',
      ':hover': t.hoverSurface,
      ':focus-within': t.hoverSurface,
    },
  },
  now: { backgroundColor: { default: t.surfaceMuted, ':hover': t.surfaceMuted } },
  open: {
    display: 'flex',
    minWidth: 0,
    height: { default: 34, [breakpoints.phone]: 46 },
    flexGrow: 1,
    alignItems: 'center',
    gap: 8,
    margin: 0,
    paddingBlock: 0,
    paddingInline: 10,
    borderWidth: 0,
    borderRadius: 'inherit',
    color: t.foreground,
    font: 'inherit',
    fontSize: { default: 13.5, [breakpoints.phone]: 15 },
    textAlign: 'start',
    backgroundColor: 'transparent',
    cursor: 'pointer',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${t.focusRing}` },
  },
  // the name makes way for the keys, and only while they are there
  named: {
    paddingInlineEnd: {
      default: 0,
      [stylex.when.ancestor(':hover')]: { default: 58, [breakpoints.phone]: 0 },
      [stylex.when.ancestor(':focus-within')]: { default: 58, [breakpoints.phone]: 0 },
    },
  },
  dot: {
    marginInlineStart: 'auto',
    opacity: {
      default: 1,
      [stylex.when.ancestor(':hover')]: { default: 0, [breakpoints.phone]: 1 },
      [stylex.when.ancestor(':focus-within')]: { default: 0, [breakpoints.phone]: 1 },
    },
  },
  said: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)' },
  keys: {
    position: 'absolute',
    insetInlineEnd: 4,
    insetBlockStart: 3,
    display: { default: 'flex', [breakpoints.phone]: 'none' },
    opacity: {
      default: 0,
      [stylex.when.ancestor(':hover')]: 1,
      [stylex.when.ancestor(':focus-within')]: 1,
    },
  },
  dots: { display: { default: 'none', [breakpoints.phone]: 'flex' } },
  naming: { display: 'flex', flexGrow: 1, paddingBlock: { default: 0, [breakpoints.phone]: 3 } },
  none: {
    margin: 0,
    paddingBlock: 34,
    fontSize: { default: 13, [breakpoints.phone]: 15 },
    textAlign: 'center',
    color: t.mutedForeground,
  },
  more: { width: '100%', marginBlockStart: 6 },
  bones: {
    display: 'grid',
    gap: { default: 20, [breakpoints.phone]: 30 },
    paddingBlock: 18,
    paddingInline: 10,
  },
})

const DAY = 86_400_000

interface Named {
  readonly id: string
  readonly title: string
}

/** the conversations there were, the last one first, by when that was */
export function HistoryList({
  hangs = false,
  onErase,
  onGone,
}: {
  /** it hangs from the title of the one that is open */
  hangs?: boolean
  onErase: (one: Named) => void
  /** one was chosen */
  onGone?: () => void
}) {
  const { id, switchTo, rename } = useTalk()
  const api = useApi(client).assistant
  const q = useApiQuery(client).assistant
  const run = useRunApi()
  const [renaming, renameAs] = useState<string>()
  const [words, seek] = useState('')
  const sought = useSettled(words.trim(), 220)
  const asked = sought === '' ? {} : { q: sought }
  const { data, hasNextPage, isFetchingNextPage, fetchNextPage } = useInfiniteQuery({
    queryKey: q.listConversations.key({ query: asked }),
    queryFn: ({ pageParam }) =>
      run(
        api.listConversations({ query: { ...asked, ...(pageParam ? { cursor: pageParam } : {}) } }),
      ),
    ...cursorPages,
    // what was found last stands until there is something else
    placeholderData: (before) => before,
  })
  const items = data?.pages.flatMap((page) => page.items) ?? []
  const today = new Date().setHours(0, 0, 0, 0)
  const days = [
    { name: m.today(), from: today, to: Infinity },
    { name: m.yesterday(), from: today - DAY, to: today },
    { name: m.lastWeek(), from: today - 7 * DAY, to: today - DAY },
    { name: m.earlier(), from: -Infinity, to: today - 7 * DAY },
  ]
    .map((day) => ({
      ...day,
      items: items.filter(({ lastActiveAt }) => {
        const at = Date.parse(lastActiveAt)
        return at >= day.from && at < day.to
      }),
    }))
    .filter((day) => day.items.length > 0)
  return (
    <div
      data-tall=""
      data-testid="assistant-history"
      {...stylex.props(hangs ? s.hang : [shared.body, s.sheet])}
    >
      <SearchField
        aria-label={m.searchHistory()}
        placeholder={m.searchHistory()}
        lead={<SearchIcon size={15} aria-hidden />}
        input={{ value: words, onChange: (e) => seek(e.currentTarget.value) }}
      />
      <div {...stylex.props(s.list)}>
        {!data ? (
          <div aria-hidden {...stylex.props(s.bones)}>
            {[62, 48, 71, 55].map((width) => (
              <Skeleton key={width} height={14} width={`${String(width)}%`} radius={5} />
            ))}
          </div>
        ) : (
          items.length === 0 && (
            <p role="status" {...stylex.props(s.none)}>
              {sought === '' ? m.emptyHistory() : m.noneFound()}
            </p>
          )
        )}
        {days.map((day) => (
          <section key={day.name}>
            <h3 {...stylex.props(s.day)}>{day.name}</h3>
            <ul {...stylex.props(s.days)}>
              {day.items.map((one) => {
                const title = one.title || m.newChat()
                const naming = () => renameAs(one.id)
                const removes = () => onErase({ id: one.id, title })
                return (
                  <li
                    key={one.id}
                    {...stylex.props(s.one, one.id === id && s.now, stylex.defaultMarker())}
                  >
                    {renaming === one.id ? (
                      <div {...stylex.props(s.naming)}>
                        <TitleEdit
                          title={one.title}
                          onDone={(next) => {
                            renameAs(undefined)
                            if (next && next !== one.title)
                              rename({ id: one.id, revision: one.revision, title: next })
                          }}
                        />
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          aria-current={one.id === id ? 'true' : undefined}
                          title={title}
                          {...stylex.props(s.open)}
                          onClick={() => {
                            switchTo(one.id)
                            onGone?.()
                          }}
                        >
                          <span {...stylex.props(shared.clip, shared.grow, s.named)}>{title}</span>
                          {one.waits > 0 && (
                            <>
                              <span aria-hidden {...stylex.props(shared.dot, s.dot)} />
                              <span {...stylex.props(s.said)}>
                                {m.toDecide({ count: one.waits })}
                              </span>
                            </>
                          )}
                        </button>
                        <span {...stylex.props(s.keys)}>
                          <IconAct small label={m.renameThis({ title })} onPress={naming}>
                            <PencilIcon size={14} />
                          </IconAct>
                          <IconAct small label={m.eraseThis({ title })} onPress={removes}>
                            <Trash2Icon size={14} />
                          </IconAct>
                        </span>
                        <span {...stylex.props(s.dots)}>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                size="icon-sm"
                                variant="ghost"
                                aria-label={m.menu()}
                                {...stylex.props(shared.smallKey)}
                              >
                                <EllipsisIcon size={18} />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onSelect={naming}>
                                <PencilIcon />
                                {m.rename()}
                              </DropdownMenuItem>
                              <DropdownMenuItem onSelect={removes}>
                                <Trash2Icon />
                                {m.erase()}
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </span>
                      </>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
        {hasNextPage && (
          <Button
            variant="ghost"
            size="sm"
            disabled={isFetchingNextPage}
            {...stylex.props(s.more)}
            onClick={() => void fetchNextPage()}
          >
            {m.more()}
          </Button>
        )}
      </div>
    </div>
  )
}

/** asks before one is gone for good */
export function Erasing({ one, onClose }: { one: Named | null; onClose: () => void }) {
  const { erase, erasing } = useTalk()
  return (
    <ConfirmDialog
      open={one !== null}
      title={m.eraseAsk()}
      description={m.confirmDelete()}
      confirmLabel={m.erase()}
      cancelLabel={m.cancel()}
      pending={erasing}
      tone="destructive"
      onConfirm={() => one && erase(one.id, onClose)}
      onCancel={onClose}
    />
  )
}

/** the same in a hand, in the place of the conversation */
export function History() {
  const [removing, remove] = useState<Named | null>(null)
  return (
    <>
      <HistoryList onErase={remove} />
      <Erasing one={removing} onClose={() => remove(null)} />
    </>
  )
}
