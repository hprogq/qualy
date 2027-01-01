import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon } from 'lucide-react'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import { PageLink, uncoverPage, useManifest } from '@qualy/web-runtime'
import type { NamespacedId } from '@qualy/ui-contract'
import type { Shown } from '../view.ts'
import * as m from '#messages'
import { ThingLink } from './Steps.tsx'

// What a step found, where a reply shows it: figures, parts of a whole, things
// by their names, or a small table. It is the same sheet whatever ability it
// came from, and everything on it is the server's.

const s = stylex.create({
  sheet: {
    overflow: 'hidden',
    borderRadius: 14,
    backgroundColor: t.surface,
    boxShadow: `inset 0 0 0 1px ${t.border}`,
    fontSize: { default: 13.5, [breakpoints.phone]: 14 },
    lineHeight: '20px',
  },
  head: {
    display: 'flex',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
    paddingBlock: '12px 0',
    paddingInline: 16,
  },
  title: { margin: 0, fontSize: 14, lineHeight: '21px', fontWeight: 600 },
  note: { flexShrink: 0, fontSize: 12.5, color: t.mutedForeground },
  block: { paddingBlock: 12, paddingInline: 16 },
  ruled: { borderBlockStartWidth: 1, borderBlockStartStyle: 'solid', borderColor: t.divider },
  // ---- figures
  figures: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(92px, 1fr))',
    gap: '14px 16px',
    margin: 0,
  },
  figure: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column-reverse',
    justifyContent: 'flex-end',
  },
  value: {
    margin: 0,
    fontSize: 21,
    lineHeight: '28px',
    fontWeight: 600,
    letterSpacing: '-0.01em',
    fontVariantNumeric: 'tabular-nums',
  },
  label: { fontSize: 12.5, lineHeight: '18px', color: t.mutedForeground },
  aside: { margin: 0, fontSize: 12.5, lineHeight: '18px', color: t.surfaceMutedForeground },
  // ---- parts of a whole
  bar: { display: 'flex', height: 8, gap: 2, overflow: 'hidden', borderRadius: 4 },
  part: (grows: number) => ({ minWidth: 3, flexGrow: grows, flexBasis: 0 }),
  legend: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '4px 18px',
    marginBlock: '10px 0',
    padding: 0,
    listStyleType: 'none',
  },
  of: { display: 'flex', alignItems: 'center', gap: 7, color: t.surfaceMutedForeground },
  many: { fontWeight: 600, color: t.foreground, fontVariantNumeric: 'tabular-nums' },
  mark: { width: 8, height: 8, flexShrink: 0, borderRadius: 2.5 },
  done: { backgroundColor: t.foreground },
  going: { backgroundColor: `color-mix(in oklab, ${t.foreground} 42%, ${t.surface})` },
  ahead: { backgroundColor: `color-mix(in oklab, ${t.foreground} 14%, ${t.surface})` },
  wanting: { backgroundColor: t.warning },
  // ---- things by their names
  things: { margin: 0, padding: 0, listStyleType: 'none' },
  thing: {
    display: 'flex',
    minHeight: { default: 38, [breakpoints.phone]: 44 },
    alignItems: 'center',
    gap: 12,
    paddingBlock: 6,
    paddingInline: 16,
  },
  who: { display: 'grid', minWidth: 0, flexGrow: 1 },
  name: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: 500,
    color: t.foreground,
  },
  nameLink: {
    textDecorationLine: { default: 'none', ':hover': 'underline' },
    textDecorationColor: `color-mix(in oklab, ${t.foreground} 28%, transparent)`,
    textUnderlineOffset: 3,
  },
  about: {
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 12.5,
    lineHeight: '18px',
    color: t.mutedForeground,
  },
  end: {
    flexShrink: 0,
    color: t.surfaceMutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  due: { color: t.warningForeground },
  // ---- a small table, which scrolls by itself where it is wider than the panel
  scrolls: { overflowX: 'auto', scrollbarWidth: 'thin' },
  table: { width: '100%', borderCollapse: 'collapse', fontVariantNumeric: 'tabular-nums' },
  th: {
    paddingBlock: '10px 6px',
    paddingInline: 8,
    fontSize: 12.5,
    fontWeight: 400,
    textAlign: 'end',
    whiteSpace: 'nowrap',
    color: t.mutedForeground,
  },
  td: {
    paddingBlock: 8,
    paddingInline: 8,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderColor: t.divider,
    textAlign: 'end',
    whiteSpace: 'nowrap',
  },
  first: {
    maxWidth: 190,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    paddingInlineStart: 16,
    textAlign: 'start',
  },
  last: { paddingInlineEnd: 16 },
  // ---- the way to all of it
  foot: {
    display: 'flex',
    minHeight: { default: 40, [breakpoints.phone]: 46 },
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingInline: 16,
    color: t.mutedForeground,
  },
  way: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 2,
    marginInlineStart: 'auto',
    borderRadius: 4,
    color: { default: t.surfaceMutedForeground, ':hover': t.foreground },
    textDecorationLine: 'none',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${t.focusRing}` },
  },
})
const TONES = { done: s.done, going: s.going, ahead: s.ahead, wanting: s.wanting }

type Block = Shown['blocks'][number]

function Drawn({ block }: { block: Block }) {
  switch (block.kind) {
    case 'figures':
      return (
        <dl {...stylex.props(s.block, s.figures)}>
          {block.items.map(({ label, value, note }) => (
            <div key={label} {...stylex.props(s.figure)}>
              {note !== null && <dd {...stylex.props(s.aside)}>{note}</dd>}
              <dd {...stylex.props(s.value)}>{value}</dd>
              <dt {...stylex.props(s.label)}>{label}</dt>
            </div>
          ))}
        </dl>
      )
    case 'parts': {
      const some = block.items.filter(({ count }) => count > 0)
      return (
        <div {...stylex.props(s.block)}>
          <div aria-hidden {...stylex.props(s.bar)}>
            {some.map(({ label, count, tone }) => (
              <span key={label} {...stylex.props(s.part(count), TONES[tone])} />
            ))}
          </div>
          <ul {...stylex.props(s.legend)}>
            {block.items.map(({ label, count, tone }) => (
              <li key={label} {...stylex.props(s.of)}>
                <span aria-hidden {...stylex.props(s.mark, TONES[tone])} />
                {label}
                <span {...stylex.props(s.many)}>{m.number({ count })}</span>
              </li>
            ))}
          </ul>
        </div>
      )
    }
    case 'things':
      return (
        <ul {...stylex.props(s.things)}>
          {block.items.map(({ name, about, end, due, object }, at) => (
            <li key={`${name} ${String(at)}`} {...stylex.props(s.thing, at > 0 && s.ruled)}>
              <span {...stylex.props(s.who)}>
                {object === null ? (
                  <span title={name} {...stylex.props(s.name)}>
                    {name}
                  </span>
                ) : (
                  <ThingLink
                    object={{ ...object, name, label: '', icon: '', version: null }}
                    xstyle={[s.name, s.nameLink]}
                  >
                    {name}
                  </ThingLink>
                )}
                {about !== null && <span {...stylex.props(s.about)}>{about}</span>}
              </span>
              {end !== null && <span {...stylex.props(s.end, due && s.due)}>{end}</span>}
            </li>
          ))}
        </ul>
      )
    case 'table': {
      const last = block.columns.length - 1
      return (
        <div tabIndex={0} {...stylex.props(s.scrolls)}>
          <table {...stylex.props(s.table)}>
            <thead>
              <tr>
                {block.columns.map((name, at) => (
                  <th
                    key={name}
                    scope="col"
                    {...stylex.props(s.th, at === 0 && s.first, at === last && s.last)}
                  >
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, line) => (
                <tr key={`${row[0] ?? ''} ${String(line)}`}>
                  {row.map((cell, at) => (
                    <td
                      key={block.columns[at]}
                      title={at === 0 ? cell : undefined}
                      {...stylex.props(s.td, at === 0 && s.first, at === last && s.last)}
                    >
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
    }
  }
}

/** to the page that has all of it; nothing where the reader has no such page */
function Way({ to }: { to: NonNullable<Shown['page']> }) {
  const page = useManifest().pages.find(({ id }) => id === to.id)
  if (!page || (page.within && to.within?.type !== page.within.type)) return null
  const { object } = page
  const params: Record<string, string> = {
    ...(page.within && to.within ? { [page.within.param]: to.within.id } : {}),
    ...(object && object.in !== 'query' && to.object ? { [object.param]: to.object.id } : {}),
  }
  // one that would need something nobody said is no way at all
  if (page.path.split('/').some((part) => part.startsWith(':') && !params[part.slice(1)]))
    return null
  return (
    <PageLink
      page={page.id as NamespacedId}
      params={params}
      search={{
        ...(page.view && to.view ? { [page.view]: to.view } : {}),
        ...(object?.in === 'query' && to.object ? { [object.param]: to.object.id } : {}),
      }}
      onClick={uncoverPage}
      {...stylex.props(s.way)}
    >
      {m.cardPage({ page: page.title ?? '' })}
      <ChevronRightIcon size={15} aria-hidden />
    </PageLink>
  )
}

export function Result({ card }: { card: Shown }) {
  const total = card.blocks.reduce<number | null>(
    (found, block) => ('total' in block ? (block.total ?? found) : found),
    null,
  )
  const way = card.page && <Way to={card.page} />
  return (
    <section
      aria-label={card.title}
      data-testid="assistant-result"
      data-card={card.number}
      {...stylex.props(s.sheet)}
    >
      <div {...stylex.props(s.head)}>
        <h3 {...stylex.props(s.title)}>{card.title}</h3>
        {card.note !== null && <span {...stylex.props(s.note)}>{card.note}</span>}
      </div>
      {card.blocks.map((block, at) => (
        <div key={at} {...stylex.props(at > 0 && s.ruled)}>
          <Drawn block={block} />
        </div>
      ))}
      {(way || total !== null) && (
        <div {...stylex.props(s.foot, s.ruled)}>
          {total !== null && <span>{m.cardTotal({ count: total })}</span>}
          {way}
        </div>
      )}
    </section>
  )
}
