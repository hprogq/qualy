import { useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import * as stylex from '@stylexjs/stylex'
import { EllipsisIcon, MessagesSquareIcon, PencilIcon, Trash2Icon } from 'lucide-react'
import { ConfirmDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { Skeleton } from '@qualy/ui/skeleton'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import { cursorPages, useApi, useApiQuery, useRunApi } from '@qualy/web-runtime'
import { useWhen } from '@qualy/web-runtime/when'
import * as m from '#messages'
import { client } from './api.ts'
import { IconAct } from './controls.tsx'
import { shared } from './shared.styles.ts'
import { useTalk } from './talk.ts'
import { TitleEdit } from './TitleEdit.tsx'

const s = stylex.create({
  list: { marginInline: { default: -12, [breakpoints.phone]: -8 }, paddingBlockEnd: 12 },
  day: {
    margin: 0,
    paddingBlock: '14px 5px',
    paddingInline: { default: 12, [breakpoints.phone]: 10 },
    fontSize: { default: 12.5, [breakpoints.phone]: 13 },
    lineHeight: '18px',
    fontWeight: 400,
    color: t.mutedForeground,
  },
  days: { display: 'grid', gap: 2, margin: 0, padding: 0, listStyleType: 'none' },
  one: {
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
    borderRadius: 12,
    backgroundColor: { default: 'transparent', ':hover': t.hoverSurface },
  },
  now: { backgroundColor: { default: t.surfaceMuted, ':hover': t.surfaceMuted } },
  open: {
    display: 'block',
    minWidth: 0,
    flexGrow: 1,
    margin: 0,
    paddingBlock: { default: 10, [breakpoints.phone]: '11px 12px' },
    paddingInline: { default: 12, [breakpoints.phone]: 10 },
    borderWidth: 0,
    borderRadius: 12,
    color: t.foreground,
    font: 'inherit',
    textAlign: 'start',
    backgroundColor: 'transparent',
    cursor: 'pointer',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${t.focusRing}` },
  },
  name: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: { default: '22px', [breakpoints.phone]: '23px' },
    fontWeight: 500,
  },
  dot: { marginInlineStart: 'auto' },
  under: {
    display: 'flex',
    gap: 12,
    fontSize: 13,
    lineHeight: '20px',
    color: t.mutedForeground,
  },
  where: { minWidth: 0, flexGrow: 1 },
  at: {
    flexShrink: 0,
    fontVariantNumeric: 'tabular-nums',
    // it makes way for the keys, which stand over it
    opacity: {
      default: 1,
      [stylex.when.ancestor(':hover')]: { default: 0, [breakpoints.phone]: 1 },
      [stylex.when.ancestor(':focus-within')]: { default: 0, [breakpoints.phone]: 1 },
    },
  },
  keys: {
    position: 'absolute',
    insetInlineEnd: 6,
    insetBlockEnd: 7,
    display: { default: 'flex', [breakpoints.phone]: 'none' },
    opacity: {
      default: 0,
      [stylex.when.ancestor(':hover')]: 1,
      [stylex.when.ancestor(':focus-within')]: 1,
    },
  },
  dots: { display: { default: 'none', [breakpoints.phone]: 'flex' } },
  naming: { display: 'flex', flexGrow: 1, paddingBlock: 8, paddingInline: 4 },
  empty: {
    display: 'grid',
    flexGrow: 1,
    placeContent: 'center',
    justifyItems: 'center',
    gap: 10,
    paddingBlockEnd: 60,
    color: t.mutedForeground,
  },
  more: {
    width: '100%',
    height: { default: 36, [breakpoints.phone]: 44 },
    marginBlock: '2px 16px',
  },
  bones: { display: 'grid', gap: 26, paddingBlockStart: 22 },
})

const DAY = 86_400_000

/** the conversations there were, the last one first, by when that was */
export function History() {
  const { id, switchTo, rename, erase, erasing } = useTalk()
  const api = useApi(client).assistant
  const q = useApiQuery(client).assistant
  const run = useRunApi()
  const when = useWhen()
  const [renaming, renameAs] = useState<string>()
  const [removing, remove] = useState<{ readonly id: string; readonly title: string }>()
  const { data, hasNextPage, isFetchingNextPage, fetchNextPage } = useInfiniteQuery({
    queryKey: q.listConversations.key({ query: {} }),
    queryFn: ({ pageParam }) =>
      run(api.listConversations({ query: pageParam ? { cursor: pageParam } : {} })),
    ...cursorPages,
  })
  const items = data?.pages.flatMap((page) => page.items) ?? []
  const today = new Date().setHours(0, 0, 0, 0)
  const days = [
    { name: m.today(), from: today, to: Infinity },
    { name: m.yesterday(), from: today - DAY, to: today },
    { name: m.earlier(), from: -Infinity, to: today - DAY },
  ]
    .map((day) => ({
      ...day,
      items: items.filter(({ lastActiveAt }) => {
        const at = Date.parse(lastActiveAt)
        return at >= day.from && at < day.to
      }),
    }))
    .filter((day) => day.items.length > 0)
  if (!data)
    return (
      <div data-tall="" aria-hidden {...stylex.props(shared.body)}>
        <div {...stylex.props(s.bones)}>
          {[62, 48, 71, 55].map((width) => (
            <Skeleton key={width} height={15} width={`${String(width)}%`} radius={5} />
          ))}
        </div>
      </div>
    )
  return (
    <div data-tall="" data-testid="assistant-history" {...stylex.props(shared.body)}>
      {items.length === 0 ? (
        <div {...stylex.props(s.empty)}>
          <MessagesSquareIcon size={26} strokeWidth={1.7} aria-hidden />
          {m.emptyHistory()}
        </div>
      ) : (
        <div {...stylex.props(s.list)}>
          {days.map((day) => (
            <section key={day.name}>
              <h3 {...stylex.props(s.day)}>{day.name}</h3>
              <ul {...stylex.props(s.days)}>
                {day.items.map((one) => {
                  const title = one.title || m.newChat()
                  const at = Date.parse(one.lastActiveAt)
                  const naming = () => renameAs(one.id)
                  const removes = () => remove({ id: one.id, title })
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
                            {...stylex.props(s.open)}
                            onClick={() => switchTo(one.id)}
                          >
                            <span {...stylex.props(s.name)}>
                              <span {...stylex.props(shared.clip)}>{title}</span>
                              {one.waits > 0 && (
                                <span aria-hidden {...stylex.props(shared.dot, s.dot)} />
                              )}
                            </span>
                            <span {...stylex.props(s.under)}>
                              <span
                                {...stylex.props(shared.clip, s.where, one.waits > 0 && shared.due)}
                              >
                                {one.waits > 0 ? m.toDecide({ count: one.waits }) : one.where}
                              </span>
                              <span {...stylex.props(s.at)}>
                                {day.from === -Infinity ? when.day(at) : when.time(at)}
                              </span>
                            </span>
                          </button>
                          <span {...stylex.props(s.keys)}>
                            <IconAct small label={m.renameThis({ title })} onPress={naming}>
                              <PencilIcon size={15} />
                            </IconAct>
                            <IconAct small label={m.eraseThis({ title })} onPress={removes}>
                              <Trash2Icon size={15} />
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
        </div>
      )}
      {hasNextPage && (
        <Button
          variant="outline"
          disabled={isFetchingNextPage}
          {...stylex.props(s.more)}
          onClick={() => void fetchNextPage()}
        >
          {m.more()}
        </Button>
      )}
      <ConfirmDialog
        open={removing !== undefined}
        title={m.eraseAsk()}
        description={m.confirmDelete()}
        confirmLabel={m.erase()}
        cancelLabel={m.cancel()}
        pending={erasing}
        tone="destructive"
        onConfirm={() => erase(removing!.id, () => remove(undefined))}
        onCancel={() => remove(undefined)}
      />
    </div>
  )
}
