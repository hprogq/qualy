'use client'

import type { ComponentType, ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { SearchIcon } from 'lucide-react'
import { state_loading } from '@qualy/web-i18n/messages'
import { ScreenFill } from '@qualy/web-runtime'
import { AtWidth } from '@qualy/ui/at-width'
import { Button } from '@qualy/ui/button'
import {
  ContentsHead,
  Folio,
  FolioBody,
  FolioFoot,
  FolioHead,
  FolioLevel,
  FolioLine,
  FolioSheet,
  type WayBack,
} from '@qualy/ui/folio'
import { Bone, Outline, OutlineLines, OutlineStrip, type OutlineLine } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// A page of a round before anything of it is known: its contents, the head of
// its sheet with the keys and tabs it always has, and room for the rest. Each
// page says what is its own; what they share stands here, where it stands on
// the page itself, so nothing moves when the page comes.

const styles = stylex.create({
  whole: { flexBasis: '0%' },
  seek: {
    display: 'flex',
    boxSizing: 'border-box',
    height: { default: 36, [breakpoints.phone]: 44 },
    alignItems: 'center',
    gap: 8,
    paddingInline: 11,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: tokens.radiusMd,
    // as large as what is typed there
    fontSize: 'var(--q-input-fz)',
    color: tokens.mutedForeground,
    backgroundColor: tokens.surface,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
  },
  seekWide: (width: number) => ({ width }),
  glyph: { width: 16, height: 16, flexShrink: 0 },
  // the crumb is a line of words above the name; its bone stands in that line
  crumb: { display: 'flex', height: 20, alignItems: 'center' },
  strip: { marginBlockEnd: 4 },
  unnamed: { display: 'flex', height: 36, alignItems: 'center' },
  tabs: { display: 'flex', alignSelf: 'stretch', gap: { default: 26, [breakpoints.phone]: 20 } },
  // as `FolioTabs` has them
  tab: {
    display: 'flex',
    height: 50,
    flexShrink: 0,
    alignItems: 'center',
    fontSize: 14,
    color: `color-mix(in oklab, ${tokens.foreground} 64%, transparent)`,
    whiteSpace: 'nowrap',
  },
  tabOn: {
    fontWeight: 600,
    color: tokens.foreground,
    boxShadow: `inset 0 -2px 0 ${tokens.foreground}`,
  },
  // a switch between the faces of a page, as `ToggleGroup` draws it for a thumb
  ways: {
    display: 'flex',
    boxSizing: 'border-box',
    height: 44,
    padding: 4,
    borderRadius: 32,
    fontSize: 14,
    fontWeight: 500,
    lineHeight: '36px',
    textAlign: 'center',
    color: tokens.mutedForeground,
    backgroundColor: tokens.surfaceMuted,
  },
  way: { minWidth: 0, flexGrow: 1, flexBasis: '0%', borderRadius: 28, whiteSpace: 'nowrap' },
  waysFit: { display: 'inline-flex' },
  wayFit: { flexGrow: 0, flexBasis: 'auto', paddingInline: 10 },
  wayOn: {
    color: tokens.foreground,
    backgroundColor: tokens.background,
    boxShadow: '0 1px 2px 0 rgb(0 0 0 / 0.08)',
  },
  // ---- in the hand ----
  hand: { display: 'flex', flexDirection: 'column' },
  handHead: {
    display: 'flex',
    minHeight: 44,
    alignItems: 'center',
    gap: 10,
    paddingBlockStart: 16,
    paddingInline: layout.pageGutter,
  },
  handBare: { gap: 2, paddingBlockStart: 12, paddingInlineEnd: 6 },
  bare: { height: 44, gap: 6, paddingInline: 10, fontSize: 15, fontWeight: 500 },
  touch: { height: 44, flexShrink: 0, fontSize: 15 },
  // the tabs of a sheet stand on a line that goes across it
  tabsAcross: {
    display: 'flex',
    minHeight: 50,
    alignItems: 'center',
    marginBlockStart: 8,
    paddingInline: layout.pageGutter,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    overflow: 'hidden',
  },
  // whose lines are shown, as the key that chooses it stands there
  scope: {
    display: 'flex',
    height: 44,
    alignItems: 'center',
    paddingInline: layout.pageGutter,
  },
  nameWaits: { display: 'flex', height: 23, alignItems: 'center' },
  pathWaits: { display: 'flex', height: 19, alignItems: 'center' },
  handName: { flexGrow: 1, fontSize: 22, lineHeight: '30px', fontWeight: 600 },
  handBlock: { paddingInline: layout.pageGutter },
  around: (above: number, under: number) => ({
    paddingBlockStart: above,
    paddingBlockEnd: under,
  }),
  handRow: { display: 'flex', gap: 8 },
  grow: { flexGrow: 1 },
  body: { overflow: 'hidden' },
})

type Icon = ComponentType<{ className?: string; 'aria-hidden'?: boolean }>

/** a key as it is going to stand there; nothing to press yet */
export function OutlineKey({
  icon: Glyph,
  name,
  main = false,
  bare = false,
  touch = false,
}: {
  icon?: Icon
  name: string
  main?: boolean
  /** without an edge, as keys stand beside the name of a page in the hand */
  bare?: boolean
  /** beside a field in the hand, and as high */
  touch?: boolean
}) {
  return (
    <Button
      variant={main ? 'default' : bare ? 'ghost' : 'outline'}
      tabIndex={-1}
      {...(bare || touch
        ? { className: stylex.props(bare && styles.bare, touch && styles.touch).className }
        : {})}
    >
      {Glyph !== undefined && <Glyph aria-hidden />}
      {name}
    </Button>
  )
}

/** a field a list is searched in */
export function OutlineSeek({ hint, wide }: { hint: string; wide?: number }) {
  return (
    <span {...stylex.props(styles.seek, wide === undefined ? styles.grow : styles.seekWide(wide))}>
      <SearchIcon aria-hidden {...stylex.props(styles.glyph)} />
      {hint}
    </span>
  )
}

export function OutlineTabs({ names, chosen }: { names: readonly string[]; chosen: number }) {
  return (
    <div {...stylex.props(styles.tabs)}>
      {names.map((name, at) => (
        <span key={name} {...stylex.props(styles.tab, at === chosen && styles.tabOn)}>
          {name}
        </span>
      ))}
    </div>
  )
}

/** the tabs of a sheet on their line across it, in the hand */
export function HandTabs(tabs: { names: readonly string[]; chosen: number }) {
  return (
    <div {...stylex.props(styles.tabsAcross)}>
      <OutlineTabs {...tabs} />
    </div>
  )
}

/** the faces of a page, the open one among them: across the page, or as wide as their names */
export function OutlineWays({
  names,
  chosen,
  fit = false,
}: {
  names: readonly string[]
  chosen: number
  fit?: boolean
}) {
  return (
    <div {...stylex.props(styles.ways, fit && styles.waysFit)}>
      {names.map((name, at) => (
        <span
          key={name}
          {...stylex.props(styles.way, fit && styles.wayFit, at === chosen && styles.wayOn)}
        >
          {name}
        </span>
      ))}
    </div>
  )
}

/** the page's own name in the hand, with the keys beside it, and what is under it */
export function HandHead({
  name,
  keys,
  bare = false,
  children,
}: {
  name: ReactNode
  keys?: ReactNode
  /** its keys stand without an edge, their words where the page ends */
  bare?: boolean
  children?: ReactNode
}) {
  return (
    <>
      <div {...stylex.props(styles.handHead, bare && styles.handBare)}>
        <h1 {...stylex.props(styles.handName)}>{name}</h1>
        {keys}
      </div>
      {children}
    </>
  )
}

/**
 * The first line of a page that is under another, in the hand. The way back is
 * there from the first and leads there; the name comes with the page, where
 * nobody knows it before.
 */
export function HandLevel({
  name,
  back,
  keys,
}: {
  name?: string | undefined
  back: WayBack
  keys?: ReactNode
}) {
  return (
    <FolioLevel
      back={back}
      name={
        name ?? (
          <span {...stylex.props(styles.nameWaits)}>
            <Bone w={132} h={18} />
          </span>
        )
      }
      keys={keys}
    />
  )
}

/** the groups a question stands in, under its name in the hand, and nobody knows which */
export function HandPath() {
  return (
    <span {...stylex.props(styles.pathWaits)}>
      <Bone w={148} h={10} />
    </span>
  )
}

/** whose lines are shown, in the hand: the name of a unit, and nobody knows which */
export function HandScope({ wide }: { wide: number }) {
  return (
    <div {...stylex.props(styles.scope)}>
      <Bone w={wide} h={15} />
    </div>
  )
}

/** something across the page in the hand, within its margins */
export function HandBlock({
  children,
  row = false,
  room = 12,
  under = 0,
}: {
  children: ReactNode
  row?: boolean
  /** how far it stands from what is over it */
  room?: number
  /** and from what is under it, beside what that keeps itself */
  under?: number
}) {
  return (
    <div {...stylex.props(styles.handBlock, styles.around(room, under), row && styles.handRow)}>
      {children}
    </div>
  )
}

export function FolioOutline({
  quiet = false,
  page,
  contents,
  note,
  wide = false,
  lines,
  title,
  known,
  crumb = false,
  tools,
  legend,
  under,
  tabs,
  foot = false,
  children,
  hand,
}: {
  /** the section it stands in says already that it waits */
  quiet?: boolean
  /** what the page is called */
  page: string
  /** what its contents are called to whoever hears them; a page without any has none */
  contents?: string
  note?: ReactNode
  wide?: boolean
  lines?: readonly OutlineLine[]
  /** what the sheet is about, where that is known */
  title?: string | undefined
  /** what is known already and stands beside that */
  known?: ReactNode
  /** it stands under groups, whose names come with it */
  crumb?: boolean
  tools?: ReactNode
  /** how many names stand over the strip; none where there is no strip */
  legend?: number
  /** something else under the name, where it is no strip */
  under?: ReactNode
  tabs?: { readonly names: readonly string[]; readonly chosen: number }
  /** a bar with how many there are at the foot */
  foot?: boolean
  /** what the sheet holds */
  children: ReactNode
  /** the same page in the hand */
  hand: ReactNode
}) {
  return (
    <Outline {...(quiet ? {} : { label: state_loading() })} xstyle={styles.whole}>
      {/* the page itself fills the window; claimed only with it, everything would move sideways */}
      {!quiet && <ScreenFill />}
      <AtWidth from={768}>
        <Folio
          wide={wide}
          {...(contents === undefined
            ? {}
            : {
                contents: (
                  <>
                    <ContentsHead title={page} {...(note === undefined ? {} : { note })} />
                    <OutlineLines {...(lines === undefined ? {} : { lines })} />
                  </>
                ),
              })}
        >
          <FolioSheet {...(contents === undefined ? { alone: true } : {})}>
            <FolioHead
              page={page}
              title={
                title ?? (
                  <span {...stylex.props(styles.unnamed)}>
                    <Bone w={132} h={22} />
                  </span>
                )
              }
              {...(crumb
                ? {
                    crumb: (
                      <span {...stylex.props(styles.crumb)}>
                        <Bone w={196} h={11} />
                      </span>
                    ),
                  }
                : {})}
              {...(known === undefined ? {} : { note: known })}
              {...(tools === undefined ? {} : { tools })}
              ruled={tabs === undefined}
            >
              {legend === undefined ? (
                under
              ) : (
                <div {...stylex.props(styles.strip)}>
                  <OutlineStrip legend={legend} />
                </div>
              )}
            </FolioHead>
            {tabs !== undefined && (
              <FolioLine>
                <OutlineTabs {...tabs} />
              </FolioLine>
            )}
            <FolioBody xstyle={styles.body}>{children}</FolioBody>
            {foot && (
              <FolioFoot>
                <Bone w={118} h={11} />
              </FolioFoot>
            )}
          </FolioSheet>
        </Folio>
      </AtWidth>
      <AtWidth below={768}>
        <div {...stylex.props(styles.hand)}>{hand}</div>
      </AtWidth>
    </Outline>
  )
}
