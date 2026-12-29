import { useCallback, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { RecoveringImage } from '../../entry/AttachmentPhotos.tsx'
import { LOOKS_LIKE_A_PHOTOGRAPH } from '../../entry/model.ts'
import { useAttachmentDescriptor } from '../../entry/use-attachment-descriptor.ts'
import { cropOf, type Place } from './crop.ts'
import type { HintSpot, HintTone } from './hints.ts'
import { LitPlaces } from './LitPlaces.tsx'
import * as m from '#messages'

// The place in the material a hint speaks of, cut out of its picture and
// shown where the hint stands. Only a picture has one: of a document nobody
// has the pages.

const styles = stylex.create({
  key: {
    display: 'block',
    width: '100%',
    padding: 0,
    textAlign: 'start',
    borderRadius: 10,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  window: {
    position: 'relative',
    display: 'block',
    containerType: 'inline-size',
    overflow: 'hidden',
    borderRadius: 10,
    backgroundColor: tokens.surfaceMuted,
    boxShadow: `0 0 0 1px ${tokens.border}`,
  },
  tall: (height: number) => ({ height }),
  paper: (paper: string, left: string, top: string) => ({
    '--paper': paper,
    position: 'absolute',
    display: 'block',
    width: 'var(--paper)',
    insetInlineStart: left,
    insetBlockStart: top,
  }),
  unknown: { position: 'absolute', inset: 0 },
  image: { display: 'block', width: '100%', maxWidth: 'none', height: 'auto' },
  // until it has said how large it is, nobody knows where the place is
  unseen: { visibility: 'hidden' },
})

function Cut({
  id,
  places,
  says,
  tone,
  tall,
  line,
}: {
  id: string
  places: readonly [Place, ...Place[]]
  says: string
  tone: HintTone
  tall: number
  line: number
}) {
  const file = useAttachmentDescriptor(id)
  const [size, setSize] = useState<{ width: number; height: number } | null>(null)
  const measure = ({ naturalWidth: width, naturalHeight: height }: HTMLImageElement) => {
    if (width > 0 && height > 0) setSize({ width, height })
  }
  // it may be there before the page listens for it
  const seat = useCallback((sheet: HTMLElement | null) => {
    const picture = sheet?.querySelector('img')
    if (picture?.complete) measure(picture)
  }, [])
  const cut = size === null ? null : cropOf(places, size, { tall, line })
  return (
    <span {...stylex.props(styles.window, styles.tall(tall))}>
      <span
        ref={seat}
        {...stylex.props(
          cut === null ? styles.unknown : styles.paper(cut.paper, cut.left, cut.top),
        )}
      >
        <RecoveringImage
          src={file.contentUrl}
          alt={says}
          loading="lazy"
          decoding="async"
          renew={file.renew}
          onLoad={(event) => measure(event.currentTarget)}
          {...stylex.props(styles.image, size === null && styles.unseen)}
        />
        {size !== null && <LitPlaces places={places.map((place) => ({ place, tone }))} />}
      </span>
    </span>
  )
}

export function Crop({
  spots,
  tone,
  tall = 104,
  line = 40,
  onOpen,
  xstyle,
}: {
  spots: readonly HintSpot[]
  tone: HintTone
  /** how tall it is, and about how tall a line of what is written stands in it */
  tall?: number
  line?: number
  /** shows all of the paper, at this place */
  onOpen?: () => void
  xstyle?: stylex.StyleXStyles
}) {
  const at = spots.find(({ place }) => place !== null)
  const { metadata } = useAttachmentDescriptor(at?.attachmentId ?? spots[0]?.attachmentId ?? '')
  if (
    at === undefined ||
    metadata === undefined ||
    !LOOKS_LIKE_A_PHOTOGRAPH.has(metadata.declaredMime)
  )
    return null
  const here = spots.filter(
    ({ attachmentId, page }) => attachmentId === at.attachmentId && page === at.page,
  )
  const cut = (
    <Cut
      id={at.attachmentId}
      places={here.flatMap(({ place }) => (place === null ? [] : [place])) as [Place, ...Place[]]}
      says={here.map(({ words }) => words).join(' ')}
      tone={tone}
      tall={tall}
      line={line}
    />
  )
  return onOpen === undefined ? (
    <div data-testid="crop" {...stylex.props(xstyle)}>
      {cut}
    </div>
  ) : (
    <button
      type="button"
      data-testid="crop"
      title={m.bench_hintShow()}
      onClick={onOpen}
      {...stylex.props(styles.key, xstyle)}
    >
      {cut}
    </button>
  )
}
