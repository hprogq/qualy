import * as stylex from '@stylexjs/stylex'
import { EyeIcon, PenLineIcon, SendIcon, ShieldCheckIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import { useList } from '@qualy/web-i18n'
import * as m from '#messages'
import { shared } from './shared.styles.ts'
import { useTalk } from './talk.ts'

const s = stylex.create({
  head: { height: 'auto', alignItems: 'flex-start', paddingBlock: '14px 12px' },
  icon: { marginBlockStart: 2 },
  title: {
    margin: 0,
    fontSize: 15,
    lineHeight: '23px',
    fontWeight: 600,
    textWrap: 'var(--q-tidy-wrap)',
  },
  body: { margin: 0, paddingBlock: 5, paddingInline: 15 },
  line: {
    display: 'grid',
    gridTemplateColumns: '18px 62px minmax(0, 1fr)',
    gap: 9,
    paddingBlock: 6,
    lineHeight: '21px',
  },
  lineIcon: { marginBlockStart: 2, color: t.mutedForeground },
  value: { margin: 0, textWrap: 'var(--q-tidy-wrap)' },
  note: {
    margin: 0,
    paddingBlock: '11px 12px',
    paddingInline: 15,
    fontSize: 13,
    lineHeight: '20px',
    color: t.mutedForeground,
  },
})

// An ability the assistant would use for the first time, held until the
// reader says yes or no (§32.111): what it reads, what it can do, and who
// all of that is sent to.
export function Permission() {
  const { thread, permit, permitting } = useTalk()
  const list = useList()
  const asked = thread?.waiting
  if (asked?.kind !== 'permission') return null
  const { name, data, operations, providers } = asked.ability
  const lines = [
    { icon: EyeIcon, label: m.permitReads(), value: list(data) },
    ...(operations.length
      ? [
          {
            icon: PenLineIcon,
            label: m.permitCan(),
            value: list(operations.map(({ label }) => label)),
          },
        ]
      : []),
    {
      icon: SendIcon,
      label: m.permitSent(),
      value: list([...new Set(providers.map((x) => x.name))]),
    },
  ]
  return (
    <section
      aria-labelledby="assistant-permission"
      data-testid="assistant-permission"
      {...stylex.props(shared.card)}
    >
      <header {...stylex.props(shared.cardHead, s.head)}>
        <ShieldCheckIcon size={18} aria-hidden {...stylex.props(shared.cardIcon, s.icon)} />
        <h3 id="assistant-permission" {...stylex.props(s.title)}>
          {m.permitTitle({ name })}
        </h3>
      </header>
      <dl {...stylex.props(s.body, shared.rule)}>
        {lines.map(({ icon: Mark, label, value }) => (
          <div key={label} {...stylex.props(s.line)}>
            <Mark size={16} aria-hidden {...stylex.props(s.lineIcon)} />
            <dt {...stylex.props(shared.mute)}>{label}</dt>
            <dd {...stylex.props(s.value)}>{value}</dd>
          </div>
        ))}
      </dl>
      {operations.length > 0 && <p {...stylex.props(s.note, shared.rule)}>{m.permitNote()}</p>}
      <footer {...stylex.props(shared.foot, shared.rule)}>
        <span {...stylex.props(shared.spring)} />
        <Button
          size="sm"
          variant="outline"
          disabled={permitting}
          {...stylex.props(shared.act)}
          onClick={() => permit('decline')}
        >
          {m.permitDecline()}
        </Button>
        <Button
          size="sm"
          disabled={permitting}
          {...stylex.props(shared.act)}
          onClick={() => permit('allow')}
        >
          {m.permitAllow()}
        </Button>
      </footer>
    </section>
  )
}
