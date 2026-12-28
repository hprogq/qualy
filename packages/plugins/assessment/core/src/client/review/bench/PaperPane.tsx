import { useCallback, useEffect, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { DownloadIcon, FileIcon, RotateCwIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Spinner } from '@qualy/ui/spinner'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { RecoveringImage } from '../../entry/AttachmentPhotos.tsx'
import { LOOKS_LIKE_A_DOCUMENT, LOOKS_LIKE_A_PHOTOGRAPH, sizeLabel } from '../../entry/model.ts'
import { useAttachmentDescriptor } from '../../entry/use-attachment-descriptor.ts'
import { useDocument } from '../../entry/use-document.ts'
import { type LitPlace, turnedPlace } from './lit.ts'
import * as m from '#messages'

// The papers of a claim one under the other, as they would lie on a desk:
// pictures and documents drawn where they stand, anything else by its name
// with the way to have it.

const styles = stylex.create({
  paper: {
    margin: 0,
    marginBlockEnd: 20,
    marginInline: 'auto',
    // the pane says how large they are while they lie in one that can be sized (paper-zoom.ts)
    width: 'calc(var(--paper-zoom, 1) * 100%)',
  },
  caption: {
    display: 'flex',
    minHeight: { default: 26, [breakpoints.phone]: 40 },
    alignItems: 'center',
    gap: 8,
    paddingBlockEnd: 5,
    paddingInlineStart: 2,
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    lineHeight: '20px',
  },
  number: {
    minWidth: 18,
    height: 18,
    flexShrink: 0,
    paddingInline: 4,
    borderRadius: 5,
    fontSize: 11.5,
    lineHeight: '18px',
    textAlign: 'center',
    fontVariantNumeric: 'tabular-nums',
    color: tokens.primaryForeground,
    backgroundColor: tokens.primary,
  },
  name: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: 500,
  },
  size: { flexShrink: 0, color: tokens.mutedForeground },
  // which field of the claim it answers
  of: {
    minWidth: 48,
    maxWidth: '50%',
    flexShrink: 1,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: 500,
  },
  nameAfter: { flexShrink: 2, fontWeight: 400, color: tokens.surfaceMutedForeground },
  tag: {
    flexShrink: 0,
    paddingInline: 6,
    borderRadius: 5,
    fontSize: 12,
    lineHeight: '19px',
    color: tokens.surfaceMutedForeground,
    backgroundColor: tokens.surface,
  },
  tagWarm: {
    fontWeight: 500,
    color: tokens.warningForeground,
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 20%, ${tokens.surface})`,
  },
  keys: { display: 'flex', flexShrink: 0, marginInlineStart: 'auto', marginInlineEnd: -4 },
  frame: {
    position: 'relative',
    overflow: 'hidden',
    borderRadius: 6,
    backgroundColor: tokens.surface,
    boxShadow: tokens.elevation2,
    cursor: 'var(--paper-cursor, auto)',
  },
  // before a picture has said how tall it is, the page keeps a sheet's room
  unknown: { aspectRatio: '1.414' },
  ratio: (ratio: number) => ({ aspectRatio: String(ratio) }),
  picture: { display: 'block', width: '100%', height: 'auto' },
  turned: (width: number, degrees: number) => ({
    position: 'absolute',
    insetBlockStart: '50%',
    insetInlineStart: '50%',
    width: `${String(width * 100)}%`,
    maxWidth: 'none',
    height: 'auto',
    transform: `translate(-50%, -50%) rotate(${String(degrees)}deg)`,
  }),
  document: { aspectRatio: '1 / 1.3', maxHeight: '88vh' },
  // a place that stands out, a little wider than what is written there
  lit: (l: number, t: number, r: number, b: number) => ({
    position: 'absolute',
    insetInlineStart: `calc(${String(l / 10)}% - 4px)`,
    insetBlockStart: `calc(${String(t / 10)}% - 3px)`,
    width: `calc(${String((r - l) / 10)}% + 8px)`,
    height: `calc(${String((b - t) / 10)}% + 6px)`,
    borderRadius: 4,
    pointerEvents: 'none',
    borderWidth: 1.5,
    borderStyle: 'solid',
    transitionProperty: 'background-color, box-shadow',
    transitionDuration: '180ms',
  }),
  litOdd: {
    borderColor: '#d9860b',
    backgroundColor: 'rgb(245 166 35 / 0.16)',
  },
  litSame: { borderColor: '#17946a', backgroundColor: 'rgb(23 148 106 / 0.13)' },
  litUnsaid: { borderColor: '#6f6d69', backgroundColor: 'rgb(111 109 105 / 0.13)' },
  // the one that was pressed, on whatever colour the paper is
  litOn: { boxShadow: '0 0 0 3px rgb(255 255 255 / 0.75), 0 2px 10px rgb(0 0 0 / 0.3)' },
  viewer: { display: 'block', width: '100%', height: '100%', borderWidth: 0 },
  waiting: {
    position: 'absolute',
    inset: 0,
    display: 'grid',
    placeItems: 'center',
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  other: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    paddingBlock: 22,
    paddingInline: 20,
    color: tokens.surfaceMutedForeground,
  },
  otherGlyph: { width: 22, height: 22, flexShrink: 0, color: tokens.mutedForeground },
})

/** whether an element has come near enough to be worth reading, once and for all */
const useSeen = () => {
  const [node, setNode] = useState<HTMLElement | null>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    if (node === null || seen) return
    if (typeof IntersectionObserver === 'undefined') return setSeen(true)
    const watch = new IntersectionObserver(
      (entries) => entries.some((entry) => entry.isIntersecting) && setSeen(true),
      { rootMargin: '600px' },
    )
    watch.observe(node)
    return () => watch.disconnect()
  }, [node, seen])
  return [setNode, seen] as const
}

const LIT = { odd: styles.litOdd, same: styles.litSame, unsaid: styles.litUnsaid } as const

function Picture({
  src,
  name,
  turns,
  lit,
  renew,
}: {
  src: string
  name: string
  /** quarter turns to the right */
  turns: number
  /** places on it that stand out */
  lit: readonly LitPlace[]
  renew: () => Promise<string | null>
}) {
  const [ratio, setRatio] = useState<number | null>(null)
  const beside = turns % 2 === 1 && ratio !== null
  const measure = ({ naturalWidth, naturalHeight }: HTMLImageElement) => {
    if (naturalWidth > 0 && naturalHeight > 0) setRatio(naturalWidth / naturalHeight)
  }
  // one the server drew may be there before the page listens for it
  const seat = useCallback((frame: HTMLElement | null) => {
    const picture = frame?.querySelector('img')
    if (picture?.complete) measure(picture)
  }, [])
  return (
    <div
      ref={seat}
      data-sheet=""
      {...stylex.props(
        styles.frame,
        ratio === null ? styles.unknown : styles.ratio(beside ? 1 / ratio : ratio),
      )}
    >
      <RecoveringImage
        src={src}
        alt={name}
        loading="lazy"
        decoding="async"
        renew={renew}
        onLoad={(event) => measure(event.currentTarget)}
        {...stylex.props(
          turns === 0 || ratio === null
            ? styles.picture
            : // lying on its side, it is as wide as the frame is tall
              styles.turned(beside ? ratio : 1, turns * 90),
        )}
      />
      {/* not before the picture has said how tall it is: they would stand elsewhere */}
      {ratio !== null &&
        lit.map(({ place, tone, on }) =>
          place === null ? null : (
            <span
              key={place.join(' ')}
              aria-hidden
              data-spot={on ? 'on' : tone}
              {...stylex.props(
                styles.lit(...turnedPlace(place, turns)),
                LIT[tone],
                on && styles.litOn,
              )}
            />
          ),
        )}
    </div>
  )
}

function Document({
  href,
  mime,
  name,
  wanted,
  page,
  renew,
}: {
  href: string
  mime: string
  name: string
  wanted: boolean
  /** the page it opens on; null for wherever its reader is */
  page: number | null
  renew: () => Promise<string | null>
}) {
  const shown = useDocument({ href, mime, renew, wanted })
  return (
    <div data-sheet="" {...stylex.props(styles.frame, styles.document)}>
      {shown.kind === 'ready' ? (
        // its reader is the browser's own, which takes the page from the address
        <iframe
          key={page}
          src={page === null ? shown.url : `${shown.url}#page=${String(page)}`}
          title={name}
          {...stylex.props(styles.viewer)}
        />
      ) : (
        <div {...stylex.props(styles.waiting)}>
          {shown.kind === 'failed' ? <p role="status">{m.entry_previewFailed()}</p> : <Spinner />}
        </div>
      )}
    </div>
  )
}

export function PaperView({
  id,
  n,
  of = null,
  added = false,
  same = false,
  lit = [],
}: {
  id: string
  /** its number among the files of the claim it came with */
  n: number
  /** the field it answers, or what it was asked for as */
  of?: string | null
  /** handed in later, when more was asked for */
  added?: boolean
  /** the claim being judged came with the same file */
  same?: boolean
  /** places in it that stand out */
  lit?: readonly LitPlace[]
}) {
  const file = useAttachmentDescriptor(id)
  const [turns, setTurns] = useState(0)
  const [seat, seen] = useSeen()
  const { metadata } = file
  const name = metadata?.filename ?? m.entry_fileUnnamed()
  const picture = metadata !== undefined && LOOKS_LIKE_A_PHOTOGRAPH.has(metadata.declaredMime)
  const document = metadata !== undefined && LOOKS_LIKE_A_DOCUMENT.has(metadata.declaredMime)
  return (
    <figure ref={seat} data-testid="paper" data-paper={n} {...stylex.props(styles.paper)}>
      <figcaption {...stylex.props(styles.caption)}>
        <span {...stylex.props(styles.number)}>{n}</span>
        {/* first what it was asked for as: its own name is whatever a phone gave it */}
        {of !== null && (
          <span title={of} {...stylex.props(styles.of)}>
            {of}
          </span>
        )}
        <span title={name} {...stylex.props(styles.name, of !== null && styles.nameAfter)}>
          {name}
        </span>
        {metadata !== undefined && (
          <span {...stylex.props(styles.size)}>{sizeLabel(Number(metadata.size))}</span>
        )}
        {added && <span {...stylex.props(styles.tag)}>{m.bench_fileAdded()}</span>}
        {same && <span {...stylex.props(styles.tag, styles.tagWarm)}>{m.bench_fileSame()}</span>}
        <span {...stylex.props(styles.keys)}>
          {picture && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={m.bench_turnFile({ name })}
              title={m.bench_turn()}
              onClick={() => setTurns((turns + 1) % 4)}
            >
              <RotateCwIcon aria-hidden />
            </Button>
          )}
          <Button variant="ghost" size="icon-sm" asChild>
            <a
              href={file.contentUrl || undefined}
              download={metadata?.filename}
              target="_blank"
              rel="noreferrer"
              aria-label={m.bench_downloadFile({ name })}
              title={m.bench_download()}
            >
              <DownloadIcon aria-hidden />
            </a>
          </Button>
        </span>
      </figcaption>
      {picture ? (
        <Picture src={file.contentUrl} name={name} turns={turns} lit={lit} renew={file.renew} />
      ) : document ? (
        <Document
          key={id}
          href={file.contentUrl}
          mime={metadata.declaredMime}
          name={name}
          wanted={seen}
          page={lit.find(({ on }) => on)?.page ?? null}
          renew={file.renew}
        />
      ) : (
        <div data-sheet="" {...stylex.props(styles.frame, styles.other)}>
          <FileIcon aria-hidden {...stylex.props(styles.otherGlyph)} />
          {m.bench_noPreview()}
        </div>
      )}
    </figure>
  )
}

const keyStyles = stylex.create({
  key: {
    display: 'flex',
    width: '100%',
    alignItems: 'center',
    gap: 11,
    padding: 0,
    textAlign: 'start',
    borderRadius: 6,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  thumb: {
    position: 'relative',
    display: 'grid',
    width: 58,
    height: 42,
    flexShrink: 0,
    placeItems: 'center',
    overflow: 'hidden',
    borderRadius: 5,
    backgroundColor: tokens.surfaceMuted,
    boxShadow: `0 0 0 1px ${tokens.border}`,
    transitionProperty: 'box-shadow',
    transitionDuration: '180ms',
  },
  // it lies before the reader now, in the pane beside
  thumbOn: { boxShadow: `0 0 0 2px ${tokens.foreground}` },
  image: { width: '100%', height: '100%', objectFit: 'cover' },
  glyph: { width: 18, height: 18, color: tokens.mutedForeground },
  n: {
    position: 'absolute',
    insetInlineStart: 3,
    insetBlockStart: 3,
    minWidth: 16,
    height: 16,
    paddingInline: 3,
    borderRadius: 4,
    fontSize: 11,
    lineHeight: '16px',
    textAlign: 'center',
    fontVariantNumeric: 'tabular-nums',
    color: tokens.background,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 80%, transparent)`,
  },
  words: { minWidth: 0 },
  name: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: 500,
  },
  size: { display: 'block', fontSize: 12.5, lineHeight: '18px', color: tokens.mutedForeground },
})

/** a file where its field stands: small, by its number, and a press brings it into sight */
export function PaperKey({
  id,
  n,
  on = false,
  onPick,
}: {
  id: string
  n: number
  /** it is the one that is being read */
  on?: boolean
  onPick: () => void
}) {
  const file = useAttachmentDescriptor(id)
  const { metadata } = file
  const name = metadata?.filename ?? m.entry_fileUnnamed()
  const picture = metadata !== undefined && LOOKS_LIKE_A_PHOTOGRAPH.has(metadata.declaredMime)
  return (
    <button
      type="button"
      data-testid="paper-key"
      data-paper-key={n}
      aria-current={on || undefined}
      onClick={onPick}
      {...stylex.props(keyStyles.key)}
    >
      <span {...stylex.props(keyStyles.thumb, on && keyStyles.thumbOn)}>
        {picture ? (
          <RecoveringImage
            src={file.thumbnailUrl}
            alt=""
            loading="lazy"
            decoding="async"
            renew={file.renewThumbnail}
            {...stylex.props(keyStyles.image)}
          />
        ) : (
          <FileIcon aria-hidden {...stylex.props(keyStyles.glyph)} />
        )}
        <span {...stylex.props(keyStyles.n)}>{n}</span>
      </span>
      <span {...stylex.props(keyStyles.words)}>
        <span title={name} {...stylex.props(keyStyles.name)}>
          {name}
        </span>
        {metadata !== undefined && (
          <span {...stylex.props(keyStyles.size)}>{sizeLabel(Number(metadata.size))}</span>
        )}
      </span>
    </button>
  )
}

const cardStyles = stylex.create({
  card: {
    display: 'block',
    width: '100%',
    padding: 0,
    textAlign: 'start',
    borderRadius: 8,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  shown: {
    display: 'grid',
    aspectRatio: '16 / 10',
    placeItems: 'center',
    overflow: 'hidden',
    borderRadius: 8,
    backgroundColor: tokens.surfaceMuted,
    boxShadow: `0 0 0 1px ${tokens.border}`,
  },
  glyph: { width: 26, height: 26, color: tokens.mutedForeground },
  line: { display: 'flex', gap: 8, marginBlockStart: 6, fontSize: 13.5, lineHeight: '20px' },
  name: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: 500,
  },
  size: { flexShrink: 0, color: tokens.mutedForeground },
  // ---- the first of them at the head of the claim ----
  cover: {
    position: 'relative',
    width: 62,
    flexShrink: 0,
    padding: 0,
    borderRadius: 7,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  coverShown: { aspectRatio: '62 / 44', borderRadius: 7 },
  coverMany: {
    position: 'absolute',
    insetInlineEnd: -6,
    insetBlockStart: -7,
    boxSizing: 'border-box',
    minWidth: 20,
    paddingInline: 5,
    borderRadius: 10,
    fontSize: 12,
    lineHeight: '20px',
    fontWeight: 600,
    textAlign: 'center',
    fontVariantNumeric: 'tabular-nums',
    color: tokens.primaryForeground,
    backgroundColor: tokens.primary,
  },
})

/** a picture of a file, or the mark of one */
function Thumb({ id, xstyle }: { id: string; xstyle?: stylex.StyleXStyles }) {
  const file = useAttachmentDescriptor(id)
  const picture =
    file.metadata !== undefined && LOOKS_LIKE_A_PHOTOGRAPH.has(file.metadata.declaredMime)
  return (
    <span {...stylex.props(cardStyles.shown, xstyle)}>
      {picture ? (
        <RecoveringImage
          src={file.thumbnailUrl}
          alt=""
          loading="lazy"
          decoding="async"
          renew={file.renewThumbnail}
          {...stylex.props(keyStyles.image)}
        />
      ) : (
        <FileIcon aria-hidden {...stylex.props(cardStyles.glyph)} />
      )}
    </span>
  )
}

/** a file where its field stands, as large as a hand held page has room for */
export function PaperCard({ id, onPick }: { id: string; onPick: () => void }) {
  const { metadata } = useAttachmentDescriptor(id)
  const name = metadata?.filename ?? m.entry_fileUnnamed()
  return (
    <button
      type="button"
      data-testid="paper-key"
      onClick={onPick}
      {...stylex.props(cardStyles.card)}
    >
      <Thumb id={id} />
      <span {...stylex.props(cardStyles.line)}>
        <span {...stylex.props(cardStyles.name)}>{name}</span>
        {metadata !== undefined && (
          <span {...stylex.props(cardStyles.size)}>{sizeLabel(Number(metadata.size))}</span>
        )}
      </span>
    </button>
  )
}

/** the first file at the head of the claim, and how many there are */
export function PaperCover({ id, many, onPick }: { id: string; many: number; onPick: () => void }) {
  return (
    <button
      type="button"
      data-testid="paper-cover"
      aria-label={m.bench_showPapers({ count: many })}
      onClick={onPick}
      {...stylex.props(cardStyles.cover)}
    >
      <Thumb id={id} xstyle={cardStyles.coverShown} />
      {many > 1 && (
        <span aria-hidden {...stylex.props(cardStyles.coverMany)}>
          {many}
        </span>
      )}
    </button>
  )
}
