import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import { useList } from '@qualy/web-i18n'
import * as m from '#messages'
import type { Capability } from '../api.ts'
import { shared } from './shared.styles.ts'

const s = stylex.create({
  askTitle: { margin: 0, fontSize: 14, fontWeight: 600 },
  askFacts: {
    display: 'grid',
    gridTemplateColumns: 'max-content minmax(0, 1fr)',
    columnGap: 12,
    rowGap: 6,
    marginBlock: 12,
    marginInline: 0,
    fontSize: 13,
    lineHeight: 1.6,
  },
  askName: { color: t.mutedForeground },
  askValue: { margin: 0 },
  askNote: { margin: 0, fontSize: 13, lineHeight: 1.7, color: t.surfaceMutedForeground },
})

// An ability the assistant would use for the first time, held until the
// reader says yes or no (§32.111): what it reads and who that is sent to.
export function Permission({
  ability,
  phone,
  pending,
  decide,
}: {
  ability: typeof Capability.Type
  phone: boolean
  pending: boolean
  decide: (decision: 'allow' | 'decline') => void
}) {
  const list = useList()
  const size = phone ? 'lg' : 'sm'
  return (
    <section
      aria-labelledby="assistant-permission"
      data-testid="assistant-permission"
      {...stylex.props(shared.box, shared.holding)}
    >
      <h2 id="assistant-permission" {...stylex.props(s.askTitle)}>
        {m.permitTitle({ name: ability.name })}
      </h2>
      <dl {...stylex.props(s.askFacts)}>
        <dt {...stylex.props(s.askName)}>{m.permitReads()}</dt>
        <dd {...stylex.props(s.askValue)}>{list(ability.data)}</dd>
        <dt {...stylex.props(s.askName)}>{m.permitSent()}</dt>
        <dd {...stylex.props(s.askValue)}>
          {list([...new Set(ability.providers.map((x) => x.name))])}
        </dd>
      </dl>
      <p {...stylex.props(s.askNote)}>{m.permitNote()}</p>
      <div {...stylex.props(shared.cardActions)}>
        <Button
          size={size}
          variant="outline"
          disabled={pending}
          {...stylex.props(shared.cardAction)}
          onClick={() => decide('decline')}
        >
          {m.permitDecline()}
        </Button>
        <Button
          size={size}
          disabled={pending}
          {...stylex.props(shared.cardAction)}
          onClick={() => decide('allow')}
        >
          {m.permitAllow()}
        </Button>
      </div>
    </section>
  )
}
