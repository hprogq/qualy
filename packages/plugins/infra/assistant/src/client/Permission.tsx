import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { Facts } from '@qualy/ui/screen'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import { useList } from '@qualy/web-i18n'
import * as m from '#messages'
import type { Waiting } from '../view.ts'
import { shared } from './shared.styles.ts'

const s = stylex.create({
  title: { margin: 0, fontSize: 14, fontWeight: 600 },
  note: {
    margin: 0,
    marginTop: 12,
    fontSize: 13,
    lineHeight: 1.6,
    color: t.surfaceMutedForeground,
  },
})

// An ability the assistant would use for the first time, held until the
// reader says yes or no (§32.111): what it reads, what it can do, and who
// all of that is sent to.
export function Permission({
  ability,
  pending,
  decide,
}: {
  ability: Extract<Waiting, { kind: 'permission' }>['ability']
  pending: boolean
  decide: (decision: 'allow' | 'decline') => void
}) {
  const list = useList()
  const { name, data, operations, providers } = ability
  return (
    <section
      aria-labelledby="assistant-permission"
      data-testid="assistant-permission"
      {...stylex.props(shared.box, shared.holding)}
    >
      <h2 id="assistant-permission" {...stylex.props(s.title)}>
        {m.permitTitle({ name })}
      </h2>
      <Facts
        columns={1}
        xstyle={shared.facts}
        items={[
          { label: m.permitReads(), value: list(data) },
          ...(operations.length
            ? [{ label: m.permitCan(), value: list(operations.map(({ label }) => label)) }]
            : []),
          { label: m.permitSent(), value: list([...new Set(providers.map((x) => x.name))]) },
        ]}
      />
      {operations.length > 0 && <p {...stylex.props(s.note)}>{m.permitNote()}</p>}
      <div {...stylex.props(shared.cardActions)}>
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          {...stylex.props(shared.cardAction, shared.cardKey)}
          onClick={() => decide('decline')}
        >
          {m.permitDecline()}
        </Button>
        <Button
          size="sm"
          disabled={pending}
          {...stylex.props(shared.cardAction, shared.cardKey)}
          onClick={() => decide('allow')}
        >
          {m.permitAllow()}
        </Button>
      </div>
    </section>
  )
}
