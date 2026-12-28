import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Trash2Icon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Textarea } from '@qualy/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { kindWords, KINDS } from './point-words.ts'
import { POINT_LONGEST, type PointKind, type PointWish } from './use-points.ts'
import * as m from '#messages'

const styles = stylex.create({
  form: {
    display: 'grid',
    gap: 10,
    marginBlock: 8,
    padding: 12,
    borderRadius: tokens.radiusLg,
    backgroundColor: tokens.surfaceInset,
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
  },
  // on a wide sheet it reaches past the lines it stands among, as a card does
  wide: { marginInline: { default: -12, [breakpoints.phone]: 0 } },
  field: {
    minHeight: 74,
    backgroundColor: tokens.surface,
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    lineHeight: '22px',
  },
  foot: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  spring: { flexGrow: 1 },
  glyph: { width: 15, height: 15 },
})

/** a point being written: what it says, and whether it is a condition or a way to work something out */
export function PointForm({
  point,
  act,
  busy,
  wide = false,
  onSave,
  onRemove,
  onClose,
}: {
  /** the one that is changed; missing for a new one */
  readonly point?: PointWish
  /** what the key says that keeps it */
  readonly act: string
  readonly busy: boolean
  readonly wide?: boolean
  readonly onSave: (point: PointWish) => void
  /** takes the point off the list, where there is no other key for it */
  readonly onRemove?: (() => void) | undefined
  readonly onClose: () => void
}) {
  const [text, setText] = useState(point?.text ?? '')
  const [kind, setKind] = useState<PointKind>(point?.kind ?? 'condition')
  const said = text.trim()
  const same = point !== undefined && said === point.text && kind === point.kind
  const save = () => {
    if (said === '' || busy) return
    if (same) onClose()
    else onSave({ ...point, kind, text: said })
  }
  return (
    <div data-testid="point-form" {...stylex.props(styles.form, wide && styles.wide)}>
      <Textarea
        autoFocus
        aria-label={m.points_title()}
        placeholder={m.point_placeholder()}
        value={text}
        maxLength={POINT_LONGEST}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) save()
          if (event.key === 'Escape') {
            event.stopPropagation()
            onClose()
          }
        }}
        className={stylex.props(styles.field).className}
      />
      <div {...stylex.props(styles.foot)}>
        <ToggleGroup
          aria-label={m.point_kind()}
          size="line"
          shape="field"
          value={kind}
          onValueChange={(value) => value !== '' && setKind(value as PointKind)}
        >
          {KINDS.map((one) => (
            <ToggleGroupItem key={one} value={one}>
              {kindWords(one)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {onRemove !== undefined && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={m.point_removeHint()}
            title={m.point_removeHint()}
            disabled={busy}
            onClick={onRemove}
          >
            <Trash2Icon aria-hidden {...stylex.props(styles.glyph)} />
          </Button>
        )}
        <span {...stylex.props(styles.spring)} />
        <Button variant="outline" size="sm" onClick={onClose}>
          {m.common_cancel()}
        </Button>
        <Button size="sm" disabled={said === '' || busy} onClick={save}>
          {act}
        </Button>
      </div>
    </div>
  )
}
