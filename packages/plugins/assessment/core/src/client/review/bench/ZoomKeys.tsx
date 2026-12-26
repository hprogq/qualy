import { useEffect, useState, useSyncExternalStore } from 'react'
import * as stylex from '@stylexjs/stylex'
import { MinusIcon, PlusIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { VisuallyHidden } from '@qualy/ui/visually-hidden'
import type { PaperZoom } from './paper-zoom.ts'
import * as m from '#messages'

const styles = stylex.create({
  size: {
    width: 50,
    flexShrink: 0,
    height: 28,
    paddingInline: 0,
    fontSize: 13,
    fontWeight: 400,
    color: tokens.surfaceMutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
})

/** the size of the papers, and the keys that change it; it alone is drawn again while they grow */
export function ZoomKeys({ zoom }: { zoom: PaperZoom }) {
  const now = useSyncExternalStore(zoom.subscribe, zoom.now, () => 1)
  const says = m.bench_zoomed({ percent: Math.round(now * 100) })
  // told once it rests, and not at every size on the way there
  const [told, setTold] = useState(says)
  useEffect(() => {
    const rests = setTimeout(() => setTold(says), 250)
    return () => clearTimeout(rests)
  }, [says])
  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={m.bench_zoomOut()}
        title={m.bench_withKey({ name: m.bench_zoomOut(), key: '−' })}
        disabled={zoom.next(-1) === undefined}
        onClick={() => zoom.step(-1)}
      >
        <MinusIcon aria-hidden />
      </Button>
      <Button
        variant="ghost"
        aria-label={m.bench_zoomReset()}
        title={m.bench_withKey({ name: m.bench_zoomReset(), key: '0' })}
        onClick={() => zoom.step(0)}
        className={stylex.props(styles.size).className}
      >
        {says}
      </Button>
      <span role="status">
        <VisuallyHidden>{told}</VisuallyHidden>
      </span>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={m.bench_zoomIn()}
        title={m.bench_withKey({ name: m.bench_zoomIn(), key: '+' })}
        disabled={zoom.next(1) === undefined}
        onClick={() => zoom.step(1)}
      >
        <PlusIcon aria-hidden />
      </Button>
    </>
  )
}
