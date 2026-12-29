import { type ReactNode, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PlusIcon, XIcon } from 'lucide-react'
import { IconKey } from '@qualy/ui/icon-key'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { glyphOf, smallEnough } from './files.ts'
import * as m from '#messages'

// Files somebody has chosen in a window that brings them in: a line to each,
// and the way to add more.

const styles = stylex.create({
  list: {
    overflow: 'hidden',
    borderRadius: 12,
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
  },
  file: {
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  line: {
    display: 'flex',
    minHeight: 44,
    alignItems: 'center',
    gap: 10,
    paddingInline: '14px 8px',
    fontSize: 14,
  },
  glyph: { width: 16, height: 16, flexShrink: 0, color: tokens.surfaceMutedForeground },
  name: {
    minWidth: 0,
    flexGrow: 1,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  cross: { width: 15, height: 15 },
  more: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    height: 44,
    alignItems: 'center',
    gap: 10,
    margin: 0,
    paddingBlock: 0,
    paddingInline: 14,
    borderWidth: 0,
    fontSize: 14,
    color: { default: tokens.surfaceMutedForeground, ':hover': tokens.foreground },
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
})

export const FileRows = ({ children }: { readonly children: ReactNode }) => (
  <div {...stylex.props(styles.list)}>{children}</div>
)

export function FileRow({
  name,
  says,
  onDrop,
  children,
}: {
  readonly name: string
  /** what there is to know of it: how large it is, or how far it has got */
  readonly says: ReactNode
  readonly onDrop: () => void
  /** what is in it, or what is wrong with it */
  readonly children?: ReactNode
}) {
  const Glyph = glyphOf(name)
  return (
    <div data-testid="brought-file" {...stylex.props(styles.file)}>
      <div {...stylex.props(styles.line)}>
        <Glyph aria-hidden {...stylex.props(styles.glyph)} />
        <span title={name} {...stylex.props(styles.name)}>
          {name}
        </span>
        {says}
        <IconKey label={m.import_dropFile({ name })} onClick={onDrop}>
          <XIcon aria-hidden {...stylex.props(styles.cross)} />
        </IconKey>
      </div>
      {children}
    </div>
  )
}

/** the last line: more of them */
export function MoreFiles({
  accept,
  onFiles,
}: {
  /** the endings of files that can be made something of */
  readonly accept?: string
  readonly onFiles: (files: readonly File[]) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <button type="button" onClick={() => input.current?.click()} {...stylex.props(styles.more)}>
        <PlusIcon aria-hidden {...stylex.props(styles.glyph)} />
        {m.import_more()}
      </button>
      <input
        ref={input}
        type="file"
        hidden
        multiple
        {...(accept === undefined ? {} : { accept })}
        onChange={(event) => {
          const chosen = [...(event.target.files ?? [])]
          event.target.value = ''
          onFiles(smallEnough(chosen))
        }}
      />
    </>
  )
}
