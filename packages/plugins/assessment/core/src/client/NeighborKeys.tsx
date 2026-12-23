import { useState, type CSSProperties, type ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'

import { Button } from '@qualy/ui/button'
import { Count } from '@qualy/ui/count'
import { DetailSheet } from '@qualy/ui/screen'
import { Spinner } from '@qualy/ui/spinner'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as commonMessages from '@qualy/web-i18n/messages'

// Going from one thing on a list to the next without going back to the list.
//
// Where the window lends no column for that list, the place of the open one
// is itself the way to it: pressed, the list opens over the work.

const styles = stylex.create({
  strip: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 2,
  },
  place: {
    paddingInline: 2,
    fontSize: 12,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
    whiteSpace: 'nowrap',
  },
  // the same words, as the way to the whole list
  opener: {
    display: 'inline-flex',
    height: 28,
    alignItems: 'center',
    gap: 2,
    borderWidth: 0,
    borderRadius: tokens.radiusMd,
    paddingInline: 6,
    backgroundColor: { default: 'transparent', ':hover': tokens.surfaceMuted },
    fontFamily: 'inherit',
    fontSize: 12,
    fontVariantNumeric: 'tabular-nums',
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    whiteSpace: 'nowrap',
    cursor: 'pointer',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  openerGlyph: { width: 14, height: 14 },
  glyph: { width: 16, height: 16 },
})

/**
 * A key with nowhere to step keeps a ghost's clear ground and only fades.
 * The widget library grounds a disabled icon key in the muted grey, which
 * on a ghost reads as the key being hovered or held - and these two can
 * stand disabled for as long as the list is loading, or at either end of it.
 */
const RESTING = {
  '--mantine-color-disabled': 'transparent',
  '--mantine-color-disabled-border': 'transparent',
} as CSSProperties

export interface NeighborKey {
  readonly label: string
  /** null where there is nothing on that side */
  readonly onPress: (() => void) | null
  /** pressed, and the page it leads to is on its way */
  readonly pending?: boolean
}

export function NeighborKeys({
  label,
  previous,
  next,
  place,
  list,
  testId,
  data,
}: {
  label: string
  previous: NeighborKey
  next: NeighborKey
  /** where the open one stands, `13 / 20`; empty until that is known */
  place: string
  /** the whole list, where it has no column of its own */
  list?:
    | {
        readonly heading: string
        /** what the way to it is called, the place included */
        readonly openLabel: string
        readonly total: number | null
        readonly testId: string
        readonly openTestId: string
        /** the list itself, told how to close the sheet once something is picked */
        readonly children: (close: () => void) => ReactNode
      }
    | undefined
  testId: string
  data?: Readonly<Record<`data-${string}`, string | number | true | undefined>>
}) {
  const [listing, setListing] = useState(false)
  const step = (key: NeighborKey, Glyph: typeof ChevronLeftIcon) => (
    <Button
      size="icon-sm"
      variant="ghost"
      aria-label={key.label}
      title={key.label}
      disabled={key.onPress === null}
      aria-busy={key.pending || undefined}
      style={RESTING}
      onClick={() => key.onPress?.()}
    >
      {key.pending === true ? (
        <Spinner aria-hidden />
      ) : (
        <Glyph aria-hidden {...stylex.props(styles.glyph)} />
      )}
    </Button>
  )
  return (
    <nav aria-label={label} data-testid={testId} {...data} {...stylex.props(styles.strip)}>
      {step(previous, ChevronLeftIcon)}
      {list === undefined ? (
        place !== '' && <span {...stylex.props(styles.place)}>{place}</span>
      ) : (
        <button
          type="button"
          data-testid={list.openTestId}
          aria-haspopup="dialog"
          aria-expanded={listing}
          aria-label={list.openLabel}
          onClick={() => setListing(true)}
          {...stylex.props(styles.opener)}
        >
          {place}
          <ChevronDownIcon aria-hidden {...stylex.props(styles.openerGlyph)} />
        </button>
      )}
      {step(next, ChevronRightIcon)}
      {list !== undefined && (
        <DetailSheet
          open={listing}
          onClose={() => setListing(false)}
          title={list.heading}
          titleAside={list.total === null ? undefined : <Count>{String(list.total)}</Count>}
          width="narrow"
          fill
          closeLabel={commonMessages.action_close()}
          testId={list.testId}
        >
          {list.children(() => setListing(false))}
        </DetailSheet>
      )}
    </nav>
  )
}
