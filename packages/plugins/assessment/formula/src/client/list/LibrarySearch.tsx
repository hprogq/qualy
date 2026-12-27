import * as stylex from '@stylexjs/stylex'
import { useEffect, useRef, useState } from 'react'
import { SearchField } from '@qualy/ui/search-field'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { SearchIcon } from 'lucide-react'
import * as m from '#messages'

const styles = stylex.create({
  field: { width: { default: 280, [breakpoints.phone]: '100%' } },
})

/** Keep composition local; publish only a settled search to the address bar. */
export function LibrarySearch({
  value,
  placeholder = m.list_search(),
  onSearch,
}: {
  value: string
  /** what of a formula is looked through */
  placeholder?: string
  onSearch: (value: string) => void
}) {
  const [text, setText] = useState(value)
  const [composing, setComposing] = useState(false)
  const commit = useRef(onSearch)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => {
    commit.current = onSearch
  }, [onSearch])
  useEffect(() => {
    setText(value)
  }, [value])
  useEffect(() => {
    if (composing || text === value) return
    timer.current = setTimeout(() => commit.current(text.slice(0, 200)), 250)
    return () => clearTimeout(timer.current)
  }, [text, value, composing])
  return (
    <SearchField
      aria-label={m.pagination_search()}
      placeholder={placeholder}
      lead={<SearchIcon size={15} aria-hidden />}
      xstyle={styles.field}
      input={{
        value: text,
        onCompositionStart: () => {
          clearTimeout(timer.current)
          setComposing(true)
        },
        onCompositionEnd: (event) => {
          setText(event.currentTarget.value)
          setComposing(false)
        },
        onChange: (event) => setText(event.currentTarget.value),
      }}
    />
  )
}
