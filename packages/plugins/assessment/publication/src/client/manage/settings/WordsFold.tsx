import * as stylex from '@stylexjs/stylex'
import { Field } from '@qualy/ui/admin'
import { Input } from '@qualy/ui/input'
import { Textarea } from '@qualy/ui/textarea'
import type { Settings } from './edited.ts'
import * as m from '#messages'

const styles = stylex.create({
  fields: { display: 'flex', flexDirection: 'column', gap: 12 },
})

/** what it is called, and what is said over the results */
export function WordsFold({
  settings: { name, notes },
  onChange,
}: {
  settings: Settings
  onChange: (change: Partial<Settings>) => void
}) {
  return (
    <div {...stylex.props(styles.fields)}>
      <Field label={m.set_name()} required>
        {(id, control) => (
          <Input
            id={id}
            {...control}
            value={name}
            maxLength={100}
            onChange={(event) => onChange({ name: event.target.value })}
          />
        )}
      </Field>
      <Field label={m.set_notes()} hint={m.set_notesHint()}>
        {(id, control) => (
          <Textarea
            id={id}
            {...control}
            value={notes}
            rows={5}
            maxLength={5000}
            onChange={(event) => onChange({ notes: event.target.value })}
          />
        )}
      </Field>
    </div>
  )
}
