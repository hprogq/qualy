import {
  Children,
  createContext,
  type CSSProperties,
  Fragment,
  isValidElement,
  type ReactNode,
} from 'react'

export const TableColumns = createContext<{
  template: string
  openable: boolean
  labels: readonly string[]
  oneLine: boolean
}>({
  template: 'minmax(0, 1fr)',
  openable: false,
  labels: [],
  oneLine: false,
})

/** the words of a head cell, for a row that has to carry them on a phone */
export const wordsOf = (node: ReactNode): string => {
  if (typeof node === 'string') return node
  if (typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(wordsOf).join('')
  if (isValidElement<{ children?: ReactNode }>(node)) return wordsOf(node.props.children)
  return ''
}

export const flatten = (nodes: readonly ReactNode[]): ReactNode[] =>
  nodes.flatMap((child) =>
    isValidElement(child) && child.type === Fragment
      ? flatten(Children.toArray((child.props as { children?: ReactNode }).children))
      : [child],
  )

/** the column's word as a CSS string, for the rule that draws it */
export const labelVar = (label: string) =>
  ({ '--q-cell-label': `"${label.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"` }) as CSSProperties
