'use client'

import { type ComponentProps, type ComponentType, createContext, use } from 'react'
import * as stylex from '@stylexjs/stylex'

import { Button } from '../button.tsx'

// What may be done with all of a page. Beside a name at a desk it is a key among
// others, with its words on it. In the hand it stands at the end of the first line
// of the page (level.tsx), where there is room for a sign or for a word, and what is
// under it stays where it is.

const styles = stylex.create({
  // its glyph ends where the page does: the line lets it stand that much further out
  sign: { width: 44, height: 44, flexShrink: 0 },
  word: { height: 44, flexShrink: 0, paddingInline: 10, fontSize: 15, fontWeight: 500 },
})

export const levelGlyph = stylex.create({ sign: { width: 23, height: 23 } })
export const levelKey = styles.sign

/** whether what is drawn stands in the first line of a page in the hand */
export const InLevel = createContext(false)

/** the same, for what offers there in a menu what are keys of their own at a desk */
export const useInLevel = () => use(InLevel)

export function FolioKey({
  icon: Icon,
  label,
  worded = false,
  variant,
  ...key
}: Omit<ComponentProps<typeof Button>, 'children' | 'size' | 'className' | 'asChild'> & {
  icon?: ComponentType<{ readonly className?: string; readonly 'aria-hidden'?: boolean }>
  label: string
  /** in the hand it is its word as well, where the sign alone would not say it */
  worded?: boolean
}) {
  if (!use(InLevel)) {
    return (
      <Button variant={variant ?? 'default'} {...key}>
        {Icon !== undefined && <Icon aria-hidden />}
        {label}
      </Button>
    )
  }
  if (Icon === undefined || worded) {
    return (
      <Button variant="ghost" {...key} className={stylex.props(styles.word).className}>
        {Icon !== undefined && <Icon aria-hidden />}
        {label}
      </Button>
    )
  }
  return (
    <Button
      variant="ghost"
      size="icon"
      {...key}
      aria-label={label}
      className={stylex.props(styles.sign).className}
    >
      <Icon aria-hidden className={stylex.props(levelGlyph.sign).className ?? ''} />
    </Button>
  )
}
