import type { Ref } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Field } from '@qualy/ui/admin'
import { Textarea } from '@qualy/ui/textarea'
import { WORDS_MAX } from '../decide/worded.ts'
import type { Quote } from './hint-words.ts'
import { Quotes } from './Quotes.tsx'

const styles = stylex.create({ box: { width: '100%' } })

/** something the reviewer writes: what to write is said in the empty box, who reads it beside its name */
export function Words({
  label,
  hint,
  seenBy,
  value,
  required = false,
  rows = 3,
  most = WORDS_MAX,
  quotes = [],
  boxRef,
  onChange,
}: {
  label: string
  /** what to write, in the words of whoever has to write it */
  hint: string
  /** who gets to read it */
  seenBy?: string
  value: string
  required?: boolean
  rows?: number
  most?: number
  /** sentences there are already, to be put among theirs */
  quotes?: readonly Quote[]
  boxRef?: Ref<HTMLTextAreaElement>
  onChange: (next: string) => void
}) {
  return (
    <Field label={label} required={required} {...(seenBy === undefined ? {} : { note: seenBy })}>
      {(id) => (
        <>
          <Textarea
            id={id}
            ref={boxRef}
            rows={rows}
            maxLength={most}
            placeholder={hint}
            aria-required={required || undefined}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            className={stylex.props(styles.box).className}
          />
          <Quotes quotes={quotes} value={value} most={most} onChange={onChange} />
        </>
      )}
    </Field>
  )
}
