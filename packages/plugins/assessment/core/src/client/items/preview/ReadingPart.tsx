import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Folded } from '@qualy/ui/folded'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as commonMessages from '@qualy/web-i18n/messages'
import { UiSlot } from '@qualy/web-runtime'
import { questionBasisSlot } from '../../../surfaces.ts'
import type { Previewed } from './previewed.ts'
import * as m from '#messages'

// What may be read about how a claim to the question is judged, by whoever
// files it and whoever judges it: the rule in its own words, and whatever
// another plugin keeps for judging by, named as it is at the bench.

const styles = stylex.create({
  part: {
    paddingBlock: '18px 14px',
    borderBlockStartWidth: { default: 1, ':first-child': 0 },
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  first: { paddingBlockStart: { default: 18, ':first-child': 4 } },
  name: {
    margin: 0,
    marginBlockEnd: 6,
    fontSize: { default: 15, [breakpoints.phone]: 17 },
    lineHeight: '22px',
    fontWeight: 600,
  },
  rule: {
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    lineHeight: { default: '25px', [breakpoints.phone]: '28px' },
    color: tokens.surfaceMutedForeground,
  },
  none: {
    margin: 0,
    paddingBlock: 72,
    paddingInline: 24,
    fontSize: 14,
    textAlign: 'center',
    color: tokens.surfaceMutedForeground,
  },
})

const part = ({ name, children }: { readonly name: string; readonly children: ReactNode }) => (
  <section key={name} aria-label={name} {...stylex.props(styles.part, styles.first)}>
    <h3 {...stylex.props(styles.name)}>{name}</h3>
    {children}
  </section>
)

export function ReadingPart({
  question: { batchId, item, draft, parts },
}: {
  question: Previewed
}) {
  const rule = draft.basis.trim()
  const none = rule === '' ? <p {...stylex.props(styles.none)}>{m.preview_noBasis()}</p> : null
  return (
    <div data-testid="preview-reading">
      {rule !== '' &&
        part({
          name: m.items_basis(),
          children: (
            <Folded
              keyed
              text={rule}
              lines={7}
              room={22}
              words={{ more: commonMessages.action_unfold(), less: commonMessages.action_fold() }}
              xstyle={styles.rule}
            />
          ),
        })}
      <UiSlot
        token={questionBasisSlot}
        context={{
          batchId,
          item: item === null ? null : { id: item.id, title: item.title },
          parts,
          shown: { kind: 'reading', part, none },
        }}
        fallback={none}
      />
    </div>
  )
}
