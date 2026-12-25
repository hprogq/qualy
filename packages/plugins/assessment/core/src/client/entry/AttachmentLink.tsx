import { useState, type ReactNode } from 'react'
import type * as React from 'react'
import * as stylex from '@stylexjs/stylex'
import { DownloadIcon, FileTextIcon, PaperclipIcon } from 'lucide-react'
import { VisuallyHidden } from '@qualy/ui/visually-hidden'
import { Button } from '@qualy/ui/button'
import { FileTile } from '@qualy/ui/dropzone'
import { PhotoView } from '@qualy/ui/photo-view'
import { AttachmentPhotos, RecoveringImage } from './AttachmentPhotos.tsx'
import { usePhotoRecovery } from './photo-recovery.ts'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

import { DocumentLightbox } from './DocumentLightbox.tsx'
import { useAttachmentDescriptor } from './use-attachment-descriptor.ts'
import { LOOKS_LIKE_A_DOCUMENT, LOOKS_LIKE_A_PHOTOGRAPH, sizeLabel } from './model.ts'
import * as m from '#messages'

// A cited file, by its own name, and - when it is a picture - as a picture.
//
// The bytes are served as a download on purpose: an html or svg file opened
// as a document would run as one. Rendering through an `<img>` does not
// reopen that door - a subresource load ignores the disposition, and an svg
// loaded this way has scripting disabled by the image spec - so a photograph
// of a certificate can be looked at without a reviewer downloading it, while
// anything that could execute stays a download.
//
// The preview is the original drawn small - there is no derived size to ask
// for - so a page citing a dozen files must not fetch a dozen originals to
// paint: each one waits for the scroll that reaches it, decodes off the main
// thread, and holds its box from the start so nothing moves when it lands.
//
// Three sizes for three places, one component so a file behaves the same in
// all of them. `line` is icon and name, for a claim card - a dozen tiles in a
// compact list would be somebody's file drawer with a claim attached. `tile`
// carries a small thumbnail beside the name, for the filing form, where a
// file is being worked with. `preview` draws the file large, for the review
// screen, whose whole job is looking at what was submitted.

const styles = stylex.create({
  cardPanel: { width: '100%', maxWidth: '24rem', backgroundColor: tokens.surface },
  arriving: {
    opacity: 0,
    transitionProperty: 'opacity',
    transitionDuration: '300ms',
  },
  arrived: {
    opacity: 1,
  },
  imgFill: {
    width: '100%',
    height: '100%',
    cursor: 'zoom-in',
    objectFit: 'cover',
  },
  lineRow: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'center',
    gap: 6,
  },
  clipIcon: {
    width: 14,
    height: 14,
    flexShrink: 0,
    color: tokens.mutedForeground,
  },
  lineName: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    textAlign: 'left',
    textUnderlineOffset: 2,
    textDecorationLine: {
      default: 'none',
      ':hover': 'underline',
    },
  },
  zoomIn: {
    cursor: 'zoom-in',
  },
  pointer: {
    cursor: 'pointer',
  },
  quietDownload: {
    flexShrink: 0,
    color: {
      default: tokens.mutedForeground,
      ':hover': tokens.foreground,
    },
  },
  smallIcon: {
    width: 14,
    height: 14,
  },
  cardFigure: {
    display: 'flex',
    width: 168,
    flexShrink: 0,
    flexDirection: 'column',
    gap: 6,
  },
  cardBox: {
    position: 'relative',
    display: 'flex',
    height: 96,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: tokens.radiusLg,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    backgroundColor: `color-mix(in oklab, ${tokens.surfaceMuted} 50%, transparent)`,
    color: tokens.mutedForeground,
  },
  cardBoxMarked: {
    borderColor: tokens.foreground,
    backgroundColor: tokens.surfaceMuted,
  },
  fillButton: {
    display: 'flex',
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: {
      default: 'default',
      ':enabled': 'pointer',
    },
  },
  fillColumn: {
    flexDirection: 'column',
    gap: 6,
  },
  docIconCard: {
    width: 22,
    height: 22,
  },
  docIconPreview: {
    width: 24,
    height: 24,
  },
  docIconTile: {
    width: 16,
    height: 16,
  },
  slotBadge: {
    position: 'absolute',
    top: 6,
    left: 6,
    borderRadius: tokens.radiusSm,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    backgroundColor: tokens.background,
    paddingInline: 4,
    fontFamily:
      'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
    fontSize: 10,
    color: tokens.foreground,
  },
  markBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    borderRadius: tokens.radiusSm,
    backgroundColor: tokens.foreground,
    paddingInline: 6,
    fontSize: 10,
    fontWeight: 500,
    whiteSpace: 'nowrap',
    color: tokens.background,
  },
  cardDownload: {
    position: 'absolute',
    right: 6,
    bottom: 6,
    display: 'flex',
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: tokens.radiusMd,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    backgroundColor: tokens.background,
    color: {
      default: tokens.mutedForeground,
      ':hover': tokens.foreground,
    },
    opacity: {
      default: 0,
      ':focus-visible': 1,
    },
    transitionProperty: 'opacity',
  },
  cardDownloadShown: {
    opacity: 1,
  },
  cardCaption: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    gap: 1,
  },
  cardName: {
    fontSize: 11,
    lineHeight: 1.375,
    overflowWrap: 'anywhere',
  },
  cardSize: {
    fontSize: 10,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  // a file among the answers of a form: a small picture of it, its name and
  // what it weighs, the whole line the way in
  row: {
    display: 'flex',
    minWidth: 0,
    maxWidth: '100%',
    alignItems: 'center',
    gap: 12,
    padding: 0,
    borderRadius: tokens.radiusSm,
    textAlign: 'start',
    color: 'inherit',
    textDecorationLine: 'none',
    cursor: 'pointer',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  rowPicture: {
    display: 'grid',
    placeItems: 'center',
    width: 56,
    height: 42,
    flexShrink: 0,
    overflow: 'hidden',
    borderRadius: tokens.radiusSm,
    backgroundColor: tokens.surfaceInset,
    boxShadow: `0 0 0 1px ${tokens.border}`,
    color: tokens.mutedForeground,
  },
  rowWords: { display: 'block', minWidth: 0 },
  rowName: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: 500,
  },
  rowSize: {
    display: 'block',
    fontSize: 12.5,
    lineHeight: '18px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  previewFigure: {
    display: 'flex',
    width: 224,
    flexDirection: 'column',
    gap: 8,
  },
  previewBox: {
    display: 'flex',
    height: 144,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: `calc(${tokens.radiusLg} + 4px)`,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    backgroundColor: `color-mix(in oklab, ${tokens.surfaceMuted} 60%, transparent)`,
    color: tokens.mutedForeground,
  },
  previewCaption: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'center',
    gap: 6,
  },
  previewName: {
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 12,
  },
  tileMediaButton: {
    display: 'flex',
    width: '100%',
    height: '100%',
    cursor: 'pointer',
    alignItems: 'center',
    justifyContent: 'center',
  },
})

/**
 * A photograph that arrives, not one that assembles.
 *
 * Tiles use a signed thumbnail when available, otherwise the original. A
 * large image paints top to bottom as it streams, scanline by scanline
 * over the placeholder. Held invisible until it has fully decoded and then
 * faded in, the tile goes from placeholder to picture in one movement. A
 * cached image is already complete before the load handler is attached, so
 * the ref checks rather than waits.
 */
function ArrivingImg({
  className,
  onLoad,
  ...rest
}: React.ComponentProps<'img'> & { src: string; renew: () => Promise<string | null> }) {
  const [ready, setReady] = useState(false)
  return (
    // The rest props are the lightbox's lifeline: PhotoView hands its child
    // the click that opens the viewer by cloning it, and a component that
    // keeps only the props it knows swallows that click - every photograph
    // on the product silently stopped opening.
    <RecoveringImage
      loading="lazy"
      decoding="async"
      {...rest}
      ref={(node) => {
        if (node !== null && node.complete) setReady(true)
      }}
      onLoad={(event) => {
        setReady(true)
        onLoad?.(event)
      }}
      className={[stylex.props(styles.arriving, ready && styles.arrived).className, className]
        .filter(Boolean)
        .join(' ')}
    />
  )
}

/** the lightbox only around a picture: everything else pays nothing for it */
function PhotoRecovery({ href, renew }: { href: string; renew: () => Promise<string | null> }) {
  usePhotoRecovery(href, renew)
  return null
}

function Shown({
  photo,
  href,
  renew,
  children,
}: {
  photo: boolean
  href: string
  renew: () => Promise<string | null>
  children: ReactNode
}) {
  return photo ? (
    <AttachmentPhotos>
      <PhotoRecovery href={href} renew={renew} />
      {children}
    </AttachmentPhotos>
  ) : (
    <>{children}</>
  )
}

export function AttachmentLink({
  attachmentId,
  variant = 'tile',
  slot,
  mark,
}: {
  attachmentId: string
  variant?: 'line' | 'tile' | 'preview' | 'card' | 'row'
  /**
   * Its number among the materials of this filing, which is also the key
   * that opens it. Only the ones still filed have one - a file that was
   * taken out is not the third thing to look at.
   */
  slot?: number | undefined
  /**
   * Whether this version is where it first appeared. Absent while nothing
   * is being compared, which is when every file is simply one of the files.
   * There is no counterpart for a file that was taken out: that one is named
   * in grey under the row, not drawn as a card among the ones still filed.
   */
  mark?: 'added' | 'supplement' | undefined
}) {
  const descriptor = useAttachmentDescriptor(attachmentId)
  const data = descriptor.metadata
  const href = descriptor.thumbnailUrl
  // A new preview can start long after the thumbnail loaded. This stable
  // endpoint authorizes each opening and redirects to a newly signed URL.
  // Already displayed thumbnails keep their bytes instead of reloading on a timer.
  const previewHref = descriptor.contentUrl
  const name = data?.filename ?? m.entry_fileUnnamed()
  const isImage = data !== undefined && LOOKS_LIKE_A_PHOTOGRAPH.has(data.declaredMime)
  const isDocument = data !== undefined && LOOKS_LIKE_A_DOCUMENT.has(data.declaredMime)
  const [reading, setReading] = useState(false)
  const openDocument = () => {
    descriptor.beginPreview()
    setReading(true)
  }
  // whether the pointer is on the card tile: the download button in its
  // corner reads that from here rather than from a selector on the figure
  const [rested, setRested] = useState(false)
  const lightbox = reading && data !== undefined && (
    <DocumentLightbox
      href={previewHref}
      renew={descriptor.renew}
      mime={data.declaredMime}
      name={name}
      onClose={() => setReading(false)}
    />
  )

  if (variant === 'line') {
    return (
      <Shown photo={isImage} href={previewHref} renew={descriptor.renew}>
        <span {...stylex.props(styles.lineRow)}>
          <PaperclipIcon aria-hidden className={stylex.props(styles.clipIcon).className} />
          {/* a picture or a document opens where it stands; anything else
              is a download */}
          {isImage ? (
            <PhotoView src={previewHref}>
              <button
                type="button"
                onClickCapture={descriptor.beginPreview}
                className={stylex.props(styles.lineName, styles.zoomIn).className}
              >
                {name}
              </button>
            </PhotoView>
          ) : isDocument ? (
            <button
              type="button"
              onClick={openDocument}
              {...stylex.props(styles.lineName, styles.pointer)}
            >
              {name}
            </button>
          ) : (
            <a
              href={descriptor.contentUrl || undefined}
              download={data?.filename}
              target="_blank"
              rel="noreferrer"
              {...stylex.props(styles.lineName)}
            >
              {name}
            </a>
          )}
          {lightbox}
          {(isImage || isDocument) && (
            <a
              href={descriptor.contentUrl || undefined}
              download={data?.filename}
              target="_blank"
              rel="noreferrer"
              {...stylex.props(styles.quietDownload)}
            >
              <DownloadIcon aria-hidden className={stylex.props(styles.smallIcon).className} />
              <VisuallyHidden>{name}</VisuallyHidden>
            </a>
          )}
        </span>
      </Shown>
    )
  }

  if (variant === 'row') {
    const words = (
      <span {...stylex.props(styles.rowWords)}>
        <span {...stylex.props(styles.rowName)}>{name}</span>
        <span {...stylex.props(styles.rowSize)}>
          {data === undefined ? '' : sizeLabel(Number(data.size))}
        </span>
      </span>
    )
    const picture = (inside: ReactNode) => (
      <span aria-hidden {...stylex.props(styles.rowPicture)}>
        {inside}
      </span>
    )
    const paper = picture(
      <FileTextIcon aria-hidden className={stylex.props(styles.docIconTile).className} />,
    )
    return (
      <Shown photo={isImage} href={previewHref} renew={descriptor.renew}>
        {isImage ? (
          <PhotoView src={previewHref}>
            <button
              type="button"
              onClickCapture={descriptor.beginPreview}
              className={stylex.props(styles.row, styles.zoomIn).className}
            >
              {picture(
                <ArrivingImg
                  src={href}
                  renew={descriptor.renewThumbnail}
                  alt=""
                  className={stylex.props(styles.imgFill).className}
                />,
              )}
              {words}
            </button>
          </PhotoView>
        ) : isDocument ? (
          <button type="button" onClick={openDocument} {...stylex.props(styles.row)}>
            {paper}
            {words}
          </button>
        ) : (
          <a
            href={descriptor.contentUrl || undefined}
            download={data?.filename}
            target="_blank"
            rel="noreferrer"
            {...stylex.props(styles.row)}
          >
            {paper}
            {words}
          </a>
        )}
        {lightbox}
      </Shown>
    )
  }

  // What is filed now, as the design draws it: a tile per file, numbered
  // with the key that opens it and marked when this version is where it
  // first appeared. A file the version took out is not one of these - it is
  // named on its own line underneath, because a tile among the tiles would
  // read as something still on offer.
  if (variant === 'card') {
    return (
      <Shown photo={isImage} href={previewHref} renew={descriptor.renew}>
        <figure
          data-file-slot={slot}
          {...stylex.props(styles.cardFigure)}
          aria-label={name}
          onMouseEnter={() => setRested(true)}
          onMouseLeave={() => setRested(false)}
        >
          <div {...stylex.props(styles.cardBox, mark !== undefined && styles.cardBoxMarked)}>
            {isImage ? (
              <PhotoView src={previewHref}>
                <ArrivingImg
                  src={href}
                  renew={descriptor.renewThumbnail}
                  onClickCapture={descriptor.beginPreview}
                  alt={name}
                  className={stylex.props(styles.imgFill).className}
                />
              </PhotoView>
            ) : (
              <button
                type="button"
                disabled={!isDocument}
                onClick={openDocument}
                {...stylex.props(styles.fillButton)}
              >
                <FileTextIcon aria-hidden className={stylex.props(styles.docIconCard).className} />
                <VisuallyHidden>{name}</VisuallyHidden>
              </button>
            )}
            {slot !== undefined && <span {...stylex.props(styles.slotBadge)}>{slot}</span>}
            {mark !== undefined && (
              <span {...stylex.props(styles.markBadge)}>
                {(mark === 'added' ? m.review_fileAdded : m.review_fileSupplement)()}
              </span>
            )}
            {/* Taking a copy is a second thought, not the reason the tile is
                here, so it waits in the corner of the picture until the
                pointer arrives - and comes back for the keyboard, which
                cannot hover. The caption belongs to the file: its name, and
                what it weighs. */}
            <a
              href={descriptor.contentUrl || undefined}
              download={data?.filename}
              target="_blank"
              rel="noreferrer"
              {...stylex.props(styles.cardDownload, rested && styles.cardDownloadShown)}
            >
              <DownloadIcon aria-hidden className={stylex.props(styles.smallIcon).className} />
              <VisuallyHidden>{name}</VisuallyHidden>
            </a>
          </div>
          <figcaption {...stylex.props(styles.cardCaption)}>
            <span {...stylex.props(styles.cardName)}>{name}</span>
            <span {...stylex.props(styles.cardSize)}>
              {data === undefined ? '' : sizeLabel(Number(data.size))}
            </span>
          </figcaption>
        </figure>
        {lightbox}
      </Shown>
    )
  }

  if (variant === 'preview') {
    return (
      <Shown photo={isImage} href={previewHref} renew={descriptor.renew}>
        <figure {...stylex.props(styles.previewFigure)}>
          <div {...stylex.props(styles.previewBox)}>
            {isImage ? (
              <PhotoView src={previewHref}>
                <ArrivingImg
                  src={href}
                  renew={descriptor.renewThumbnail}
                  onClickCapture={descriptor.beginPreview}
                  alt={name}
                  className={stylex.props(styles.imgFill).className}
                />
              </PhotoView>
            ) : (
              <button
                type="button"
                disabled={!isDocument}
                onClick={openDocument}
                {...stylex.props(styles.fillButton, styles.fillColumn)}
              >
                <FileTextIcon
                  aria-hidden
                  className={stylex.props(styles.docIconPreview).className}
                />
                <VisuallyHidden>{name}</VisuallyHidden>
              </button>
            )}
          </div>
          <figcaption {...stylex.props(styles.previewCaption)}>
            <span {...stylex.props(styles.previewName)} title={name}>
              {name}
            </span>
            <a
              href={descriptor.contentUrl || undefined}
              download={data?.filename}
              target="_blank"
              rel="noreferrer"
              {...stylex.props(styles.quietDownload)}
            >
              <DownloadIcon aria-hidden className={stylex.props(styles.smallIcon).className} />
              <VisuallyHidden>{name}</VisuallyHidden>
            </a>
          </figcaption>
        </figure>
        {lightbox}
      </Shown>
    )
  }

  return (
    <Shown photo={isImage} href={previewHref} renew={descriptor.renew}>
      <FileTile
        className={stylex.props(styles.cardPanel).className}
        media={
          isImage ? (
            <PhotoView src={previewHref}>
              <ArrivingImg
                src={href}
                renew={descriptor.renewThumbnail}
                onClickCapture={descriptor.beginPreview}
                alt={name}
                className={stylex.props(styles.imgFill).className}
              />
            </PhotoView>
          ) : isDocument ? (
            <button type="button" onClick={openDocument} {...stylex.props(styles.tileMediaButton)}>
              <FileTextIcon aria-hidden className={stylex.props(styles.docIconTile).className} />
              <VisuallyHidden>{name}</VisuallyHidden>
            </button>
          ) : (
            <FileTextIcon aria-hidden className={stylex.props(styles.docIconTile).className} />
          )
        }
        name={name}
        meta={data === undefined ? undefined : sizeLabel(Number(data.size))}
        actions={
          <Button variant="ghost" size="icon-sm" asChild>
            <a
              href={descriptor.contentUrl || undefined}
              download={data?.filename}
              target="_blank"
              rel="noreferrer"
            >
              <DownloadIcon aria-hidden />
              <VisuallyHidden>{name}</VisuallyHidden>
            </a>
          </Button>
        }
      />
      {lightbox}
    </Shown>
  )
}
