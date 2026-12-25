import type { Ref } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Field } from '@qualy/ui/admin'
import { Textarea } from '@qualy/ui/textarea'
import { WORDS_MAX } from '../decide/worded.ts'

const styles = stylex.create({ box: { width: '100%' } })

/** something the reviewer writes, with who reads it said where it is still empty */
export function Words({
  label,
  hint,
  value,
  required = false,
  rows = 3,
  most = WORDS_MAX,
  boxRef,
  onChange,
}: {
  label: string
  hint: string
  value: string
  required?: boolean
  rows?: number
  most?: number
  boxRef?: Ref<HTMLTextAreaElement>
  onChange: (next: string) => void
}) {
  return (
    <Field label={label} required={required}>
      {(id) => (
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
      )}
    </Field>
  )
}
