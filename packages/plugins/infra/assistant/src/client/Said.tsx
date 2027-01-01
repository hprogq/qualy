import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { DownloadIcon, XIcon } from 'lucide-react'
import { PersonalFiles } from '@qualy/plugin-storage/content'
import { NamedIcon } from '@qualy/ui/named-icon'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import { useManifest } from '@qualy/web-runtime'
import * as m from '#messages'
import type { Entry, Thing } from '../view.ts'
import { fileMark, sizeOf } from './file-mark.tsx'
import { shared } from './shared.styles.ts'
import { ThingLink } from './Steps.tsx'

/** a message is this tall before it is folded, which no more than a few of them are */
const FOLDED = 153
const s = stylex.create({
  me: { display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 },
  // where a conversation opens, before any script has run (Thread)
  last: { scrollSnapAlign: 'start' },
  on: {
    display: 'flex',
    maxWidth: '88%',
    alignItems: 'center',
    gap: 5,
    fontSize: { default: 12.5, [breakpoints.phone]: 13 },
    lineHeight: '18px',
    color: t.mutedForeground,
  },
  onIcon: { width: 14, height: 14, flexShrink: 0 },
  words: {
    boxSizing: 'border-box',
    width: 'fit-content',
    maxWidth: '88%',
    margin: 0,
    paddingBlock: 9,
    paddingInline: 15,
    borderRadius: '16px 16px 5px 16px',
    fontSize: 15,
    lineHeight: '24px',
    whiteSpace: 'pre-line',
    backgroundColor: t.surfaceMuted,
  },
  folded: {
    maxHeight: FOLDED,
    overflow: 'hidden',
    maskImage: `linear-gradient(#000 calc(100% - 46px), transparent)`,
  },
  more: {
    padding: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    color: { default: t.mutedForeground, ':hover': t.foreground },
    font: 'inherit',
    fontSize: 13,
    cursor: 'pointer',
  },
  // what was answered, each under what was asked: alone it would read as
  // something the reader never wrote
  asked: {
    boxSizing: 'border-box',
    width: '88%',
    marginInlineStart: 'auto',
    paddingBlock: '11px 12px',
    paddingInline: 15,
    borderRadius: '16px 16px 5px 16px',
    backgroundColor: t.surfaceMuted,
  },
  pair: {
    marginBlockStart: { default: 10, ':first-child': 0 },
    paddingBlockStart: { default: 10, ':first-child': 0 },
    borderBlockStartWidth: { default: 1, ':first-child': 0 },
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: t.divider,
  },
  question: {
    display: 'block',
    fontSize: 13,
    lineHeight: '20px',
    color: t.mutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
  answer: {
    display: 'block',
    fontSize: 15,
    lineHeight: '23px',
    fontWeight: 500,
    whiteSpace: 'pre-line',
  },
  // ---- a file, or anything else that goes along by its name
  chip: {
    display: 'inline-flex',
    boxSizing: 'border-box',
    maxWidth: 'min(100%, 260px)',
    height: 44,
    alignItems: 'center',
    gap: 10,
    margin: 0,
    paddingBlock: 0,
    paddingInline: '6px 12px',
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: t.border,
    borderRadius: 11,
    color: t.foreground,
    font: 'inherit',
    textAlign: 'start',
    backgroundColor: { default: t.surface, ':is(button):hover': t.hoverSurface },
    cursor: { default: null, ':is(button)': 'pointer' },
  },
  chipMark: {
    display: 'grid',
    width: 32,
    height: 32,
    flexShrink: 0,
    placeItems: 'center',
    borderRadius: 8,
    color: t.surfaceMutedForeground,
    backgroundColor: t.surfaceMuted,
  },
  chipIcon: { width: 17, height: 17, strokeWidth: 1.7 },
  chipLink: { textDecorationLine: 'none' },
  chipName: { display: 'block', fontSize: 13, lineHeight: '17px', fontWeight: 500 },
  chipMore: { display: 'block', fontSize: 11.5, lineHeight: '15px', color: t.mutedForeground },
  save: { flexShrink: 0, color: t.mutedForeground },
  // ---- the same in the input, where it is only named
  tag: {
    display: 'inline-flex',
    maxWidth: '100%',
    height: { default: 28, [breakpoints.phone]: 32 },
    alignItems: 'center',
    gap: 6,
    paddingInline: '10px 5px',
    // the corner of the box it stands in, less the way to it
    borderRadius: { default: 12, [breakpoints.phone]: 14 },
    fontSize: { default: 12.5, [breakpoints.phone]: 13 },
    lineHeight: '18px',
    color: t.surfaceMutedForeground,
    backgroundColor: t.surfaceMuted,
  },
  tagIcon: { width: 14, height: 14, flexShrink: 0, strokeWidth: 1.7 },
  tagEnd: { flexShrink: 0, color: t.mutedForeground },
  tagKey: {
    display: 'grid',
    width: { default: 19, [breakpoints.phone]: 28 },
    height: { default: 19, [breakpoints.phone]: 28 },
    flexShrink: 0,
    placeItems: 'center',
    marginInlineEnd: { default: null, [breakpoints.phone]: -3 },
    padding: 0,
    borderWidth: 0,
    borderRadius: '50%',
    color: { default: t.mutedForeground, ':hover': t.foreground },
    backgroundColor: { default: 'transparent', ':hover': t.hoverSurface },
    cursor: 'pointer',
  },
})

/** something that goes with a message, named in the input for as long as it is not sent */
export function Tag({
  icon,
  name,
  end,
  removes,
  onRemove,
  bad = false,
  testId = 'assistant-chip',
}: {
  icon: ReactNode
  name: string
  end?: string | undefined
  /** what the key that takes it out is called */
  removes: string
  onRemove: () => void
  /** it cannot go along */
  bad?: boolean
  testId?: string
}) {
  return (
    <span
      data-testid={testId}
      data-bad={bad || undefined}
      {...stylex.props(s.tag, bad && shared.due)}
    >
      {icon}
      <span {...stylex.props(shared.clip)}>{name}</span>
      {end && <span {...stylex.props(s.tagEnd)}>{end}</span>}
      <button
        type="button"
        title={removes}
        aria-label={removes}
        {...stylex.props(s.tagKey)}
        onClick={onRemove}
      >
        <XIcon size={12} aria-hidden />
      </button>
    </span>
  )
}
export const TagIcon = ({ name }: { name: string }) => (
  <NamedIcon name={name} className={stylex.props(s.tagIcon).className} />
)

type Shown = Extract<Entry, { kind: 'user' }>['files'][number]
type Along = Pick<Shown, 'name' | 'icon'> & {
  readonly object?: Thing | null
  readonly kept?: Shown['kept']
}

// What the reader sent: what they were at when they wrote it, what it carried,
// and their words. A file is saved again from there, and what is of the
// product leads to where it stands.
export function Sent({
  text,
  files,
  on = [],
  last = false,
  onFile,
}: {
  text: string
  files: readonly Along[]
  on?: readonly { readonly icon: string; readonly name: string }[]
  /** nothing was said after it */
  last?: boolean
  /** saves one of them; none while the message is on its way */
  onFile?: (index: number) => void
}) {
  const identity = useManifest().identity
  const words = useRef<HTMLParagraphElement>(null)
  const [long, tell] = useState(false)
  const [whole, unfold] = useState(false)
  useLayoutEffect(() => {
    const el = words.current
    if (el) tell(el.scrollHeight > FOLDED + 40)
  }, [text])
  return (
    <div data-said="" {...stylex.props(s.me, last && s.last)}>
      {on.map(({ icon, name }, at) => (
        <span key={at} {...stylex.props(s.on)}>
          <NamedIcon name={icon} className={stylex.props(s.onIcon).className} />
          <span {...stylex.props(shared.clip)}>{name}</span>
        </span>
      ))}
      {files.map(({ name, icon, object, kept }, at) => {
        // one of their own space is opened as it was uploaded, and is there until they delete it
        const gone = kept != null && kept.id === null
        const said = (
          <>
            <span {...stylex.props(s.chipMark)}>
              {icon === null ? (
                fileMark(name)
              ) : (
                <NamedIcon name={icon} className={stylex.props(s.chipIcon).className} />
              )}
            </span>
            {kept ? (
              <span {...stylex.props(shared.grow)}>
                <span {...stylex.props(shared.clip, s.chipName)}>{name}</span>
                <span {...stylex.props(s.chipMore)}>
                  {gone
                    ? m.fileRemoved()
                    : kept.pages !== null && kept.pages > 1
                      ? `${m.filePagesInAll({ count: kept.pages })}  ${sizeOf(kept.size)}`
                      : sizeOf(kept.size)}
                </span>
              </span>
            ) : (
              <span {...stylex.props(shared.clip, s.chipName)}>{name}</span>
            )}
            {icon === null && onFile && !kept && (
              <DownloadIcon size={15} aria-hidden {...stylex.props(s.save)} />
            )}
          </>
        )
        if (object)
          return (
            <ThingLink key={at} object={object} xstyle={[s.chip, s.chipLink]}>
              {said}
            </ThingLink>
          )
        if (kept?.id && identity !== undefined)
          return (
            <a
              key={at}
              href={PersonalFiles.at({}).contentUrl(kept.id, identity)}
              target="_blank"
              rel="noreferrer"
              data-testid="assistant-chip"
              title={name}
              {...stylex.props(s.chip, s.chipLink)}
            >
              {said}
            </a>
          )
        return icon === null && onFile && !kept ? (
          <button
            key={at}
            type="button"
            data-testid="assistant-chip"
            title={m.downloadFile({ name })}
            {...stylex.props(s.chip)}
            onClick={() => onFile(at)}
          >
            {said}
          </button>
        ) : (
          <span key={at} data-testid="assistant-chip" {...stylex.props(s.chip)}>
            {said}
          </span>
        )
      })}
      {text && (
        <p ref={words} {...stylex.props(s.words, long && !whole && s.folded)}>
          {text}
        </p>
      )}
      {long && (
        <button type="button" {...stylex.props(s.more)} onClick={() => unfold(!whole)}>
          {whole ? m.foldText() : m.unfoldText()}
        </button>
      )}
    </div>
  )
}

export function Asked({
  pairs,
  last = false,
}: {
  pairs: readonly { readonly question: string; readonly answer: string }[]
  last?: boolean
}) {
  return (
    <div
      data-said=""
      data-testid="assistant-asked"
      role="group"
      aria-label={m.asked()}
      {...stylex.props(s.asked, last && s.last)}
    >
      {pairs.map((p, at) => (
        <div key={at} {...stylex.props(s.pair)}>
          <span {...stylex.props(s.question)}>{p.question}</span>
          <span {...stylex.props(s.answer)}>{p.answer}</span>
        </div>
      ))}
    </div>
  )
}
