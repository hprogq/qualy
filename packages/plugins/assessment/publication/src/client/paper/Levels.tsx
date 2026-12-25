import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon, SearchIcon } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { SearchField } from '@qualy/ui/search-field'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { SeenPlace } from '../api.ts'
import { LevelRing } from './OwnRing.tsx'
import { topShare } from './rings.ts'
import * as m from '#messages'

// The units somebody has a place in, the narrowest first: a column of keys at
// a desk, one key with the rest behind it on a phone.

const styles = stylex.create({
  column: {
    display: 'flex',
    boxSizing: 'border-box',
    width: 266,
    flexShrink: 0,
    alignSelf: 'stretch',
    flexDirection: 'column',
    justifyContent: 'center',
    marginInlineStart: -10,
  },
  find: { flexShrink: 0, marginBlockEnd: 6, backgroundColor: tokens.surface },
  glyph: { width: 14, height: 14 },
  list: { display: 'flex', flexDirection: 'column', gap: 2, margin: -2, padding: 2 },
  // three of them and the top of the next, which says that there are more
  many: {
    maxHeight: 218,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    scrollbarWidth: 'thin',
  },
  level: {
    boxSizing: 'border-box',
    display: 'flex',
    width: '100%',
    height: 58,
    flexShrink: 0,
    alignItems: 'center',
    gap: 12,
    paddingInline: '10px 12px',
    borderRadius: 11,
    textAlign: 'start',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  on: {
    backgroundColor: { default: tokens.surface, ':hover': tokens.surface },
    boxShadow: {
      default: `0 0 0 1px ${tokens.border}, 0 1px 2px rgb(0 0 0 / 0.05)`,
      ':focus-visible': `0 0 0 2px ${tokens.focusRing}`,
    },
  },
  inMenu: { borderRadius: 9 },
  inMenuOn: {
    boxShadow: {
      default: 'none',
      ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}`,
    },
    backgroundColor: { default: tokens.surfaceMuted, ':hover': tokens.surfaceMuted },
  },
  words: { minWidth: 0, flexGrow: 1 },
  name: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: 500,
  },
  kind: {
    display: 'block',
    fontSize: 12.5,
    lineHeight: '18px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  figures: { flexShrink: 0, textAlign: 'end', fontVariantNumeric: 'tabular-nums' },
  place: { display: 'block', whiteSpace: 'nowrap' },
  placed: { fontSize: 16, fontWeight: 600 },
  of: { fontSize: 13, color: tokens.mutedForeground },
  none: { margin: 0, padding: 12, fontSize: 13, color: tokens.mutedForeground },
  // ---- the one key of a phone ----
  key: {
    boxSizing: 'border-box',
    display: 'flex',
    width: '100%',
    minHeight: 50,
    alignItems: 'center',
    gap: 10,
    paddingInline: '14px 12px',
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: 12,
    textAlign: 'start',
    backgroundColor: tokens.surface,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  keyName: {
    minWidth: 0,
    flexGrow: 1,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: 600,
  },
  keyMany: { flexShrink: 0, fontSize: 13, color: tokens.mutedForeground },
  keyGlyph: { width: 18, height: 18, flexShrink: 0, color: tokens.mutedForeground },
  window: { gap: 0, padding: 6 },
  inWindow: { maxHeight: 'min(420px, 60dvh)', overflowY: 'auto', overscrollBehavior: 'contain' },
})

/** past this many they are found by name */
const FINDS = 8

const nameOf = ({ unit }: SeenPlace) => unit?.name ?? m.level_all()

function Level({
  place,
  chosen,
  menu = false,
  onChoose,
}: {
  place: SeenPlace
  chosen: boolean
  menu?: boolean
  onChoose: () => void
}) {
  const { kind, place: at, of } = place
  return (
    <button
      type="button"
      aria-pressed={chosen}
      data-level={place.level}
      onClick={onChoose}
      {...stylex.props(
        styles.level,
        menu && styles.inMenu,
        chosen && styles.on,
        menu && chosen && styles.inMenuOn,
      )}
    >
      <LevelRing place={at} of={of} />
      <span {...stylex.props(styles.words)}>
        <span title={nameOf(place)} {...stylex.props(styles.name)}>
          {nameOf(place)}
        </span>
        {kind !== null && <span {...stylex.props(styles.kind)}>{kind}</span>}
      </span>
      <span {...stylex.props(styles.figures)}>
        <span {...stylex.props(styles.place)}>
          <span {...stylex.props(styles.placed)}>{m.figure_people({ count: at })}</span>{' '}
          <span {...stylex.props(styles.of)}>{m.ring_of({ of })}</span>
        </span>
        <span {...stylex.props(styles.kind)}>{m.level_top({ share: topShare(at, of) })}</span>
      </span>
    </button>
  )
}

function Lines({
  places,
  chosen,
  menu = false,
  onChoose,
}: {
  places: readonly SeenPlace[]
  chosen: string
  menu?: boolean
  onChoose: (level: string) => void
}) {
  const [words, setWords] = useState('')
  const sought = words.trim().toLocaleLowerCase()
  const finds = places.length > FINDS
  const shown =
    sought === ''
      ? places
      : places.filter((place) =>
          `${nameOf(place)} ${place.kind ?? ''}`.toLocaleLowerCase().includes(sought),
        )
  return (
    <>
      {finds && (
        <SearchField
          aria-label={m.level_find()}
          placeholder={m.level_count({ count: places.length })}
          lead={<SearchIcon aria-hidden {...stylex.props(styles.glyph)} />}
          input={{ value: words, onChange: (event) => setWords(event.currentTarget.value) }}
          xstyle={styles.find}
        />
      )}
      <div
        role="group"
        aria-label={m.level_title()}
        {...stylex.props(styles.list, menu ? styles.inWindow : finds && styles.many)}
      >
        {shown.map((place) => (
          <Level
            key={place.level}
            place={place}
            chosen={place.level === chosen}
            menu={menu}
            onChoose={() => onChoose(place.level)}
          />
        ))}
        {shown.length === 0 && <p {...stylex.props(styles.none)}>{m.level_none()}</p>}
      </div>
    </>
  )
}

export function LevelColumn(props: {
  places: readonly SeenPlace[]
  chosen: string
  onChoose: (level: string) => void
}) {
  return (
    <div data-testid="levels" {...stylex.props(styles.column)}>
      <Lines {...props} />
    </div>
  )
}

export function LevelMenu({
  places,
  chosen,
  onChoose,
}: {
  places: readonly SeenPlace[]
  chosen: string
  onChoose: (level: string) => void
}) {
  const [open, setOpen] = useState(false)
  const here = places.find(({ level }) => level === chosen)
  if (here === undefined) return null
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger data-testid="levels" {...stylex.props(styles.key)}>
        <span {...stylex.props(styles.keyName)}>
          {here.kind === null
            ? nameOf(here)
            : m.level_named({ kind: here.kind, name: nameOf(here) })}
        </span>
        <span {...stylex.props(styles.keyMany)}>{m.level_many({ count: places.length })}</span>
        <ChevronDownIcon aria-hidden {...stylex.props(styles.keyGlyph)} />
      </PopoverTrigger>
      <PopoverContent
        width="target"
        aria-label={m.level_title()}
        fitViewport
        xstyle={styles.window}
      >
        <Lines
          places={places}
          chosen={chosen}
          menu
          onChoose={(level) => {
            setOpen(false)
            onChoose(level)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}
