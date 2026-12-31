import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowRightIcon } from 'lucide-react'
import type { ChoiceSchema } from '@qualy/value-schema'
import * as commonMessages from '@qualy/web-i18n/messages'
import { FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLingering } from '@qualy/ui/use-lingering'
import { Choice } from '../../Choice.tsx'
import { admittedSchemaOf } from '../../editor/draft/schema.ts'
import type { Matching, Question } from '../../editor/use-question.ts'
import * as m from '#messages'

// Two lists of options that become one: a field that is there already, and a
// determination that goes by other words. Nobody can tell from the words
// which stands for which, so whoever links them says it, once.

const styles = stylex.create({
  says: { margin: 0, lineHeight: '24px', color: tokens.surfaceMutedForeground },
  table: { width: '100%', marginBlockStart: 14, borderCollapse: 'collapse' },
  th: {
    height: 32,
    fontSize: 13,
    fontWeight: 400,
    textAlign: 'start',
    color: tokens.mutedForeground,
  },
  td: {
    height: 52,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    overflowWrap: 'anywhere',
  },
  name: { width: '42%' },
  arrow: { width: 28, color: tokens.mutedForeground },
  glyph: { display: 'block', width: 14, height: 14 },
  foot: { display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8 },
  twice: { marginInlineEnd: 'auto', fontSize: 13, color: tokens.danger },
})

export function MatchOptions({ question }: { question: Question }) {
  const asked = question.matching
  const shown = useLingering(asked)
  return shown === null ? null : (
    <Matches
      key={`${shown.handle} ${shown.fieldId}`}
      question={question}
      asked={shown}
      open={asked !== null}
    />
  )
}

function Matches({
  question,
  asked,
  open,
}: {
  question: Question
  asked: Matching
  open: boolean
}) {
  const recognition = question.recognitionOf(asked.handle)
  const seat = question.parameterOf(asked.handle)
  const field = question.draft.fields.find(({ id }) => id === asked.fieldId)
  const admitted =
    recognition === undefined || seat === undefined
      ? undefined
      : (admittedSchemaOf(recognition, seat.schema) as ChoiceSchema)
  const labels = admitted?.['x-qualy-enumLabels'] ?? {}
  const theirs = (admitted?.enum ?? []).map((value) => ({ value, label: labels[value] ?? value }))
  const mine = (field?.options ?? []).filter(({ enabled }) => enabled)
  // those that say the same are matched from the start
  const [to, setTo] = useState<Readonly<Record<string, string>>>(() =>
    Object.fromEntries(
      mine.flatMap(({ id, label }) => {
        const same = theirs.find((one) => one.label.trim() === label.trim())
        return same === undefined ? [] : [[id, same.value]]
      }),
    ),
  )
  const used = Object.values(to)
  const twice = used.some((value, at) => used.indexOf(value) !== at)
  const shut = () => question.setMatching(null)
  return (
    <FormDialog
      open={open}
      title={m.setup_matchTitle()}
      onClose={shut}
      footer={
        <div {...stylex.props(styles.foot)}>
          {twice && <span {...stylex.props(styles.twice)}>{m.setup_matchTwice()}</span>}
          <Button variant="outline" onClick={shut}>
            {commonMessages.action_cancel()}
          </Button>
          <Button
            disabled={twice || used.length < mine.length}
            onClick={() => question.applyMapping(asked.handle, asked.fieldId, to)}
          >
            {m.setup_match()}
          </Button>
        </div>
      }
    >
      <div data-testid="match-options">
        <p {...stylex.props(styles.says)}>
          {m.setup_matchSays({
            field: field?.label.trim() || m.items_fieldUnnamed(),
            determination: recognition?.label.trim() || m.items_fieldUnnamed(),
          })}
        </p>
        <table {...stylex.props(styles.table)}>
          <thead>
            <tr>
              <th scope="col" {...stylex.props(styles.th, styles.name)}>
                {m.setup_matchFrom()}
              </th>
              <th {...stylex.props(styles.th, styles.arrow)} />
              <th scope="col" {...stylex.props(styles.th)}>
                {m.setup_matchTo()}
              </th>
            </tr>
          </thead>
          <tbody>
            {mine.map(({ id, label }) => (
              <tr key={id}>
                <td {...stylex.props(styles.td)}>{label}</td>
                <td {...stylex.props(styles.td, styles.arrow)}>
                  <ArrowRightIcon aria-hidden {...stylex.props(styles.glyph)} />
                </td>
                <td {...stylex.props(styles.td)}>
                  <Choice
                    aria-label={m.setup_matchOf({ name: label })}
                    value={to[id] ?? ''}
                    placeholder={m.setup_choose()}
                    options={theirs}
                    onChange={(next) => setTo((was) => ({ ...was, [id]: next }))}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </FormDialog>
  )
}
