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
  FolioLine,
  FolioSheet,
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
    fontSize: { default: 14, [breakpoints.phone]: 15 },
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
  tab: {
    display: 'flex',
    height: 50,
    alignItems: 'center',
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    color: tokens.surfaceMutedForeground,
    whiteSpace: 'nowrap',
  },
  tabOn: {
    fontWeight: 600,
    color: tokens.foreground,
    boxShadow: `inset 0 -2px 0 ${tokens.foreground}`,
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
  handName: { flexGrow: 1, fontSize: 22, lineHeight: '30px', fontWeight: 600 },
  handBlock: { paddingInline: layout.pageGutter, paddingBlockStart: 12 },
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
}: {
  icon?: Icon
  name: string
  main?: boolean
}) {
  return (
    <Button variant={main ? 'default' : 'outline'} tabIndex={-1}>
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

/** the page's own name in the hand, with the keys beside it, and what is under it */
export function HandHead({
  name,
  keys,
  children,
}: {
  name: ReactNode
  keys?: ReactNode
  children?: ReactNode
}) {
  return (
    <>
      <div {...stylex.props(styles.handHead)}>
        <h1 {...stylex.props(styles.handName)}>{name}</h1>
        {keys}
      </div>
      {children}
    </>
  )
}

/** something across the page in the hand, within its margins */
export function HandBlock({ children, row = false }: { children: ReactNode; row?: boolean }) {
  return <div {...stylex.props(styles.handBlock, row && styles.handRow)}>{children}</div>
}

export function FolioOutline({
  quiet = false,
  page,
  contents,
  note,
  wide = false,
  lines,
  title,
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
      {!quiet && <ScreenFill from="tablet" />}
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
