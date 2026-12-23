import * as stylex from '@stylexjs/stylex'
import { FilePlusIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import type { CreationPreview } from '../api.ts'
import { shared } from './shared.styles.ts'

const s = stylex.create({
  heldHead: { gap: 12 },
  heldMark: { height: 36, width: 36, borderRadius: 10 },
  heldWarn: { color: t.warningForeground },
  cardDetail: { fontSize: 12, lineHeight: 1.5, color: t.mutedForeground },
})

// A draft the assistant would create, held in the conversation until the
// reader says yes or no (ruling 32.110).
export function Creation({
  preview,
  phone,
  pending,
  decide,
}: {
  preview: typeof CreationPreview.Type
  phone: boolean
  pending: boolean
  decide: (decision: 'create' | 'decline') => void
}) {
  const size = phone ? 'lg' : 'sm'
  return (
    <div {...stylex.props(shared.box, shared.holding)} data-testid="assistant-creation">
      <div {...stylex.props(shared.row, s.heldHead)}>
        <span {...stylex.props(shared.fx, s.heldMark)}>
          <FilePlusIcon size={18} />
        </span>
        <span {...stylex.props(shared.chipWords, shared.grow)}>
          <span {...stylex.props(shared.clip, shared.label)}>{preview.name}</span>
          <span {...stylex.props(s.cardDetail, preview.failed > 0 && s.heldWarn)}>
            {preview.failed > 0
              ? m.createTrialMixed({ passed: preview.passed, failed: preview.failed })
              : m.createTrialPassed({ count: preview.passed })}
          </span>
        </span>
      </div>
      <div {...stylex.props(shared.cardActions)}>
        <Button
          size={size}
          variant="outline"
          disabled={pending}
          {...stylex.props(shared.cardAction)}
          onClick={() => decide('decline')}
        >
          {m.createDecline()}
        </Button>
        <Button
          size={size}
          disabled={pending}
          {...stylex.props(shared.cardAction)}
          onClick={() => decide('create')}
        >
          {m.createConfirm()}
        </Button>
      </div>
    </div>
  )
}
