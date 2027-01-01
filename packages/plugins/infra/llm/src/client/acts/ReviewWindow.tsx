import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { NamedIcon } from '@qualy/ui/named-icon'
import type { CapabilityState } from '../../api.ts'
import { AgreeWindow } from './AgreeWindow.tsx'
import { Changes } from './Changes.tsx'
import * as m from '#messages'

// The agreement once more, because something it rests on is not what was
// confirmed: what changed, from what to what, and what goes on once somebody
// has confirmed it.

const styles = stylex.create({
  title: { margin: 0, marginBlockEnd: 12, fontSize: 15, lineHeight: '22px', fontWeight: 600 },
  next: { marginBlockStart: 26 },
  says: { margin: 0, marginBlockEnd: 22, lineHeight: '24px', textWrap: 'var(--q-tidy-wrap)' },
  ability: { display: 'flex', minHeight: 34, alignItems: 'center', gap: 10 },
  glyph: { width: 17, height: 17, strokeWidth: 1.6 },
})

export function ReviewWindow({
  title,
  says,
  action,
  service,
  abilities,
  body,
  pending,
  onConfirm,
  onClose,
}: {
  title: string
  /** why it is read once more */
  says?: string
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
  return (
    <AgreeWindow
      title={title}
      about={m.review_changes()}
      first={
        <>
          {says && <p {...stylex.props(styles.says)}>{says}</p>}
          <Changes of={service} />
          {abilities.length > 0 && (
            <>
              <h3 {...stylex.props(styles.title, service.added.length > 0 && styles.next)}>
                {m.review_goesOn()}
              </h3>
              {abilities.map(({ code, name, icon }) => (
                <div key={code} {...stylex.props(styles.ability)}>
                  <NamedIcon
                    name={icon ?? 'sparkle'}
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
