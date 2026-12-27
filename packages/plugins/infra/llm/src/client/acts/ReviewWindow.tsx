import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowRightIcon } from 'lucide-react'
import { NamedIcon } from '@qualy/ui/named-icon'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { CapabilityState } from '../../api.ts'
import { conditionChanges } from '../condition-changes.ts'
import { AgreeWindow } from './AgreeWindow.tsx'
import * as m from '#messages'

// The agreement once more, because something it rests on is not what was
// confirmed: what changed, from what to what, and what goes on once somebody
// has confirmed it.

const styles = stylex.create({
  title: { margin: 0, marginBlockEnd: 12, fontSize: 15, lineHeight: '22px', fontWeight: 600 },
  next: { marginBlockStart: 26 },
  changes: { display: 'grid', gap: 10 },
  change: {
    paddingBlock: '13px 14px',
    paddingInline: 16,
    borderRadius: 12,
    backgroundColor: tokens.surface,
    boxShadow: `inset 0 0 0 1px ${tokens.border}, 0 1px 2px oklch(0 0 0 / 0.035)`,
  },
  kind: { display: 'block', fontSize: 13, lineHeight: '20px', color: tokens.mutedForeground },
  was: {
    display: 'block',
    marginBlockStart: 4,
    lineHeight: '21px',
    color: tokens.mutedForeground,
    textDecorationLine: 'line-through',
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 38%, transparent)`,
  },
  now: { display: 'flex', gap: 8, marginBlockStart: 4, lineHeight: '21px', fontWeight: 500 },
  arrow: {
    width: 14,
    height: 14,
    flexShrink: 0,
    marginBlockStart: 3.5,
    color: tokens.mutedForeground,
  },
  ability: { display: 'flex', minHeight: 34, alignItems: 'center', gap: 10 },
  glyph: { width: 17, height: 17, strokeWidth: 1.6 },
})

export function ReviewWindow({
  title,
  action,
  service,
  abilities,
  body,
  pending,
  onConfirm,
  onClose,
}: {
  title: string
  action: string
  service: CapabilityState
  /** the ones that go on with it */
  abilities: readonly CapabilityState[]
  body: string
  pending: boolean
  onConfirm: () => void
  onClose: () => void
}) {
  // given under one text: another one put in its place has nobody's word yet
  const [agreed, agree] = useState<string | null>(null)
  const changes = conditionChanges(service)
  return (
    <AgreeWindow
      title={title}
      about={m.review_changes()}
      first={
        <>
          {changes.length > 0 && (
            <>
              <h3 {...stylex.props(styles.title)}>{m.review_changes()}</h3>
              <div data-testid="ai-moved" {...stylex.props(styles.changes)}>
                {changes.map(({ kind, name, before, after }) => (
                  <div key={kind} {...stylex.props(styles.change)}>
                    <span {...stylex.props(styles.kind)}>{name}</span>
                    {before.map((one) => (
                      <del key={one} {...stylex.props(styles.was)}>
                        {one}
                      </del>
                    ))}
                    {after.map((one) => (
                      <span key={one} {...stylex.props(styles.now)}>
                        {before.length > 0 && (
                          <ArrowRightIcon aria-hidden {...stylex.props(styles.arrow)} />
                        )}
                        {one}
                      </span>
                    ))}
                  </div>
                ))}
              </div>
            </>
          )}
          {abilities.length > 0 && (
            <>
              <h3 {...stylex.props(styles.title, changes.length > 0 && styles.next)}>
                {m.review_goesOn()}
              </h3>
              {abilities.map(({ code, name, icon }) => (
                <div key={code} {...stylex.props(styles.ability)}>
                  <NamedIcon
                    name={icon ?? 'sparkles'}
                    className={stylex.props(styles.glyph).className}
                  />
                  {name}
                </div>
              ))}
            </>
          )}
        </>
      }
      text={body}
      stale={false}
      waits={false}
      asks={null}
      ready
      agreed={agreed === body}
      onAgree={(on) => agree(on ? body : null)}
      action={action}
      pending={pending}
      onConfirm={onConfirm}
      onClose={onClose}
    />
  )
}
