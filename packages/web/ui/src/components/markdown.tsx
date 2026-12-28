'use client'

import { Children, createContext, isValidElement, useContext, useMemo } from 'react'
import type * as React from 'react'
import * as stylex from '@stylexjs/stylex'
import ReactMarkdown, { type Components, type Options } from 'react-markdown'
import remarkGfm from 'remark-gfm'

import { seatOf } from '../lib/xstyle.ts'
import { tokens } from '../theme/tokens.stylex.ts'

// Markdown written by somebody else - a model's reply, most of the time -
// shown as the product's own elements.
//
// The text is untrusted. It is parsed into React elements and never into
// HTML: raw HTML in it shows as the characters it is, links pass the
// library's protocol filter, and images are not drawn at all. An image is a
// request the reader's browser makes the moment it renders, so a reply that
// was talked into naming a URL would leak whatever it put in that URL
// without anybody clicking anything; its alt text stands in its place.
//
// The last block owes nothing to what follows it, so none carries a bottom
// margin into the box around the reply.
//
// Headings are kept small. In a reply they mark a section of an answer, not
// a page, and a page-sized heading inside a side panel outshouts the panel.
//
// `document` is the other kind of text: an agreement, read from top to
// bottom. Its headings are a document's, its numbered clauses hang - the
// number stands clear of the words, at the depth it counts at - and the
// first column of a table names its row. The words are the same in both.

const styles = stylex.create({
  root: {
    fontSize: 'inherit',
    lineHeight: 1.6,
    overflowWrap: 'anywhere',
  },
  p: { margin: 0, marginBlockEnd: { default: '0.6em', ':last-child': 0 } },
  heading: {
    fontSize: '1em',
    fontWeight: 600,
    margin: 0,
    marginBlockStart: '0.9em',
    marginBlockEnd: '0.4em',
  },
  list: {
    margin: 0,
    marginBlockEnd: { default: '0.6em', ':last-child': 0 },
    paddingInlineStart: '1.4em',
  },
  // said again here: the product's lists carry no marks, and the ones in a
  // text are what tells one point from the next
  bullets: { listStyleType: 'disc' },
  numbers: { listStyleType: 'decimal' },
  item: { marginBlock: '0.15em', '::marker': { color: tokens.mutedForeground } },
  strong: { fontWeight: 600 },
  link: {
    color: 'inherit',
    textDecorationLine: 'underline',
    textDecorationColor: tokens.border,
    textUnderlineOffset: 2,
  },
  code: {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    fontSize: '0.9em',
    borderRadius: tokens.radiusSm,
    paddingInline: 4,
    paddingBlock: 1,
    backgroundColor: tokens.surfaceMuted,
    color: tokens.foreground,
  },
  pre: {
    margin: 0,
    marginBlockEnd: { default: '0.6em', ':last-child': 0 },
    padding: 10,
    overflowX: 'auto',
    borderRadius: tokens.radiusMd,
    backgroundColor: tokens.surfaceInset,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    color: tokens.foreground,
  },
  blockCode: {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    fontSize: '0.85em',
    whiteSpace: 'pre',
  },
  quote: {
    margin: 0,
    marginBlockEnd: { default: '0.6em', ':last-child': 0 },
    paddingInlineStart: 10,
    borderInlineStartWidth: 2,
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.border,
    color: tokens.mutedForeground,
  },
  rule: {
    marginBlock: '0.8em',
    borderWidth: 0,
    borderBlockStartWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
  },
  tableWrap: { overflowX: 'auto', marginBlockEnd: { default: '0.6em', ':last-child': 0 } },
  table: { borderCollapse: 'collapse', fontSize: '0.92em' },
  cell: {
    textAlign: 'start',
    verticalAlign: 'top',
    paddingBlock: 4,
    paddingInline: 8,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
  },
  head: { fontWeight: 600, backgroundColor: tokens.surfaceInset },
})

// how far a clause's number and an item's number stand in front of the words
const CLAUSE = '3.1em'
const ITEM = '2.8em'
const doc = stylex.create({
  root: { fontSize: 'inherit', lineHeight: 1.8, overflowWrap: 'anywhere' },
  title: {
    margin: 0,
    marginBlockEnd: '0.6em',
    fontSize: '1.6em',
    fontWeight: 600,
    lineHeight: 1.35,
    // whatever ground its words are set in, a document's own names are its ink
    color: tokens.foreground,
  },
  heading: {
    margin: 0,
    marginBlockStart: { default: '2.2em', ':first-child': 0 },
    marginBlockEnd: '0.8em',
    fontSize: '1.2em',
    fontWeight: 600,
    lineHeight: 1.4,
    color: tokens.foreground,
  },
  sub: { fontSize: '1em' },
  strong: { fontWeight: 600, color: tokens.foreground },
  p: { margin: 0, marginBlockEnd: { default: '0.75em', ':last-child': 0 } },
  // the lines under the title that say which document this is
  meta: { marginBlockEnd: 0, fontSize: '0.9em', color: tokens.surfaceMutedForeground },
  metaLast: {
    marginBlockEnd: '1.4em',
    paddingBlockEnd: '1.4em',
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  clause: { paddingInlineStart: CLAUSE, textIndent: `calc(-1 * ${CLAUSE})` },
  item: { paddingInlineStart: `calc(${CLAUSE} + ${ITEM})`, textIndent: `calc(-1 * ${ITEM})` },
  underClause: { paddingInlineStart: CLAUSE },
  underItem: { paddingInlineStart: `calc(${CLAUSE} + ${ITEM})` },
  number: { display: 'inline-block', width: CLAUSE, textIndent: 0, fontWeight: 500 },
  itemNumber: { display: 'inline-block', width: ITEM, textIndent: 0 },
  tableWrap: { overflowX: 'auto' },
  table: {
    width: '100%',
    borderCollapse: 'collapse',
    fontSize: '0.95em',
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
  },
  cell: {
    paddingBlock: 12,
    paddingInline: 0,
    textAlign: 'start',
    verticalAlign: 'top',
    lineHeight: 1.7,
    fontWeight: 400,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  rowName: { width: '32%', paddingInlineEnd: 16, fontWeight: 500 },
  // a few names and what each one is: a sheet to glance over, not a table to
  // read across, so it is set without rules
  sheet: { borderBlockStartWidth: 0, fontSize: 'inherit' },
  // The space is between the lines and not around them. Taken back with a
  // margin instead, it left the wrapper shorter than the table in it, and
  // three lines came with a scrollbar.
  sheetCell: {
    paddingBlockStart: { default: 12, ':is(tr:first-child > *)': 0 },
    paddingBlockEnd: 0,
    borderBlockEndWidth: 0,
    lineHeight: 1.5,
  },
  sheetName: {
    width: '6em',
    paddingInlineEnd: 12,
    fontWeight: 400,
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
  },
})

/** `**` with words between two of them, which begin and end with none */
const HEAVY = /\*\*(?!\s)([^*]+?)(?<!\s)\*\*/u

/**
 * Words that were meant to be heavy and are not. The rules for `**` go by the
 * blanks between words: after a full stop it only ends what is heavy where a
 * blank follows, and Chinese has none. What is left over of such pairs is
 * taken for what it was meant to be.
 */
const heavy = () => (tree: Block) => {
  const parts = (value: string): Block[] => {
    const found = HEAVY.exec(value)
    if (found === null) return value === '' ? [] : [{ type: 'text', value }]
    return [
      ...parts(value.slice(0, found.index)),
      { type: 'strong', children: [{ type: 'text', value: found[1]! }] },
      ...parts(value.slice(found.index + found[0].length)),
    ]
  }
  const visit = (block: Block) => {
    if (block.children === undefined) return
    block.children = block.children.flatMap((child) => {
      if (child.type === 'text' && child.value?.includes('**') === true) return parts(child.value)
      visit(child)
      return [child]
    })
  }
  visit(tree)
}

type Place = 'sheet' | 'meta' | 'meta-last' | 'clause' | 'item' | 'under-clause' | 'under-item'
interface Block {
  type: string
  depth?: number
  ordered?: boolean | null
  value?: string
  children?: Block[]
  position?: { start: { offset?: number } }
  data?: { hProperties?: Record<string, string | number> }
}

/**
 * Gives an item of a numbered list the number it was written with. Left to
 * itself a list counts on from its first number, and the third and the fifth
 * clause of some rules would read as the third and the fourth. A number that
 * goes no further than the one before it is how a list asks to be counted.
 */
const numbered = () => (tree: Block, file: { toString: () => string }) => {
  const source = String(file)
  const visit = (block: Block) => {
    let last = -1
    for (const child of block.children ?? []) {
      if (block.type === 'list' && block.ordered) {
        const written = /^\d+/.exec(source.slice(child.position?.start.offset))
        const number = written === null ? -1 : Number(written[0])
        if (number > last) child.data = { hProperties: { value: number } }
        last = Math.max(last, number)
      }
      visit(child)
    }
  }
  visit(tree)
}

/**
 * Where each paragraph of a numbered document stands, told from how it
 * starts: `2.1` opens a clause, `(1)` an item of it, and a paragraph with
 * neither continues the one above. The number moves out of the words and is
 * drawn in front of them; nothing is added and nothing is lost.
 */
const placed = () => (tree: Block) => {
  let depth: 'none' | 'clause' | 'item' = 'none'
  let titled = false
  let meta: Block | undefined
  const say = (block: Block, place: Place, number?: string) => {
    block.data = {
      hProperties: {
        'data-place': place,
        ...(number === undefined ? {} : { 'data-number': number }),
      },
    }
  }
  for (const block of tree.children ?? []) {
    // a table with nothing said in its head only lays names beside values
    if (
      block.type === 'table' &&
      block.children?.[0]?.children?.every((cell) => (cell.children ?? []).length === 0)
    )
      say(block, 'sheet')
    if (block.type === 'heading') {
      depth = 'none'
      titled = block.depth === 1
      continue
    }
    if (block.type !== 'paragraph') {
      titled = false
      continue
    }
    const first = block.children?.[0]
    const text = first?.type === 'text' ? (first.value ?? '') : ''
    if (titled && block.children?.length === 1 && text !== '' && text.length <= 40) {
      if (meta !== undefined) say(meta, 'meta')
      say(block, 'meta-last')
      meta = block
      continue
    }
    titled = false
    const number = /^(\d+\.\d+)\s+|^([(（]\d+[)）])\s*/u.exec(text)
    if (first !== undefined && number !== null) {
      depth = number[1] === undefined ? 'item' : 'clause'
      first.value = text.slice(number[0].length)
      say(block, depth, number[1] ?? number[2])
    } else if (depth !== 'none') say(block, depth === 'clause' ? 'under-clause' : 'under-item')
  }
}

/** how the names of a text are drawn, by their places in the list it was given */
const Names = createContext<((index: number) => React.ReactNode) | undefined>(undefined)

const components: Components = {
  p: ({ children }) => <p {...stylex.props(styles.p)}>{children}</p>,
  h1: ({ children }) => <h3 {...stylex.props(styles.heading)}>{children}</h3>,
  h2: ({ children }) => <h3 {...stylex.props(styles.heading)}>{children}</h3>,
  h3: ({ children }) => <h4 {...stylex.props(styles.heading)}>{children}</h4>,
  h4: ({ children }) => <h4 {...stylex.props(styles.heading)}>{children}</h4>,
  h5: ({ children }) => <h4 {...stylex.props(styles.heading)}>{children}</h4>,
  h6: ({ children }) => <h4 {...stylex.props(styles.heading)}>{children}</h4>,
  ul: ({ children }) => <ul {...stylex.props(styles.list, styles.bullets)}>{children}</ul>,
  ol: ({ children, start }) => (
    <ol start={start} {...stylex.props(styles.list, styles.numbers)}>
      {children}
    </ol>
  ),
  li: ({ children, value }) => (
    <li value={value} {...stylex.props(styles.item)}>
      {children}
    </li>
  ),
  strong: ({ children }) => <strong {...stylex.props(styles.strong)}>{children}</strong>,
  a: ({ children, href }) => (
    <a href={href} target="_blank" rel="noreferrer noopener" {...stylex.props(styles.link)}>
      {children}
    </a>
  ),
  pre: ({ children }) => <pre {...stylex.props(styles.pre)}>{children}</pre>,
  // a fenced block arrives as <pre><code>; inline code has no <pre> above it
  code: ({ children, className }) =>
    className?.startsWith('language-') || String(children).includes('\n') ? (
      <code {...stylex.props(styles.blockCode)}>{children}</code>
    ) : (
      <code {...stylex.props(styles.code)}>{children}</code>
    ),
  blockquote: ({ children }) => <blockquote {...stylex.props(styles.quote)}>{children}</blockquote>,
  hr: () => <hr {...stylex.props(styles.rule)} />,
  table: ({ children }) => (
    <div {...stylex.props(styles.tableWrap)}>
      <table {...stylex.props(styles.table)}>{children}</table>
    </div>
  ),
  th: ({ children }) => <th {...stylex.props(styles.cell, styles.head)}>{children}</th>,
  td: ({ children }) => <td {...stylex.props(styles.cell)}>{children}</td>,
  img: ({ alt }) => <span>{alt}</span>,
  // One component for every name in every text, told by its place what to draw:
  // one made anew with each drawing would lose whatever stands open in it.
  mark: function Name(mark) {
    return useContext(Names)?.(Number((mark as { 'data-name'?: string })['data-name'])) ?? null
  },
}

const PLACES = {
  meta: [doc.meta],
  'meta-last': [doc.meta, doc.metaLast],
  clause: [doc.clause],
  item: [doc.item],
  'under-clause': [doc.underClause],
  'under-item': [doc.underItem],
} as const satisfies Record<Exclude<Place, 'sheet'>, readonly stylex.StyleXStyles[]>

const InSheet = createContext(false)

const documentComponents: Components = {
  ...components,
  h1: ({ children }) => <h3 {...stylex.props(doc.title)}>{children}</h3>,
  h2: ({ children }) => <h4 {...stylex.props(doc.heading)}>{children}</h4>,
  h3: ({ children }) => <h5 {...stylex.props(doc.heading, doc.sub)}>{children}</h5>,
  strong: ({ children }) => <strong {...stylex.props(doc.strong)}>{children}</strong>,
  p: ({ children, ...rest }) => {
    const said = rest as { 'data-place'?: Exclude<Place, 'sheet'>; 'data-number'?: string }
    const place = said['data-place']
    const number = said['data-number']
    return (
      <p {...stylex.props(doc.p, ...(place === undefined ? [] : PLACES[place]))}>
        {number !== undefined && (
          <span {...stylex.props(place === 'clause' ? doc.number : doc.itemNumber)}>
            {place === 'clause' ? `${number} ` : number}
          </span>
        )}
        {children}
      </p>
    )
  },
  table: ({ children, ...rest }) => {
    const sheet = (rest as { 'data-place'?: Place })['data-place'] === 'sheet'
    return (
      <div {...stylex.props(doc.tableWrap)}>
        <table {...stylex.props(doc.table, sheet && doc.sheet)}>
          <InSheet value={sheet}>{children}</InSheet>
        </table>
      </div>
    )
  },
  // the rows name themselves, so a head over them would only repeat it
  thead: () => null,
  tr: function Row({ children }) {
    const sheet = useContext(InSheet)
    const [name, ...rest] = Children.toArray(children)
    return (
      <tr>
        <th
          scope="row"
          {...stylex.props(doc.cell, doc.rowName, sheet && doc.sheetCell, sheet && doc.sheetName)}
        >
          {isValidElement<{ children?: React.ReactNode }>(name) ? name.props.children : name}
        </th>
        {rest}
      </tr>
    )
  },
  td: function Cell({ children }) {
    return <td {...stylex.props(doc.cell, useContext(InSheet) && doc.sheetCell)}>{children}</td>
  },
}

// Two ranges in one paragraph, "2~5" and "10~20", are no words struck out:
// that takes the tilde doubled.
const extended: Options['remarkPlugins'] = [[remarkGfm, { singleTilde: false }], numbered, heavy]
const documentPlugins = [...extended, placed]

const NO_NAMES: readonly string[] = []
/** a piece of the text in elements, as far as names are looked for in it */
interface Drawn {
  type: string
  value?: string
  tagName?: string
  properties?: Record<string, string | number>
  children?: Drawn[]
}
/** in code a name is a part of the code, and a link leads somewhere already */
const KEPT_WHOLE: ReadonlySet<string> = new Set(['code', 'pre', 'a'])

/**
 * Parts the words where one of these names stands. Of two that begin alike the
 * longer one is meant. What each becomes is `named`'s to say.
 */
const parted = (names: readonly string[]) => () => (tree: Drawn) => {
  const ordered = names
    .flatMap((name, index) => (name === '' ? [] : [{ name, index }]))
    .toSorted((a, b) => b.name.length - a.name.length)
  const cut = (text: string): Drawn[] => {
    for (const { name, index } of ordered) {
      const at = text.indexOf(name)
      if (at === -1) continue
      return [
        ...cut(text.slice(0, at)),
        {
          type: 'element',
          tagName: 'mark',
          properties: { dataName: index },
          children: [{ type: 'text', value: name }],
        },
        ...cut(text.slice(at + name.length)),
      ]
    }
    return text === '' ? [] : [{ type: 'text', value: text }]
  }
  const visit = (node: Drawn) => {
    if (node.children === undefined || KEPT_WHOLE.has(node.tagName ?? '')) return
    node.children = node.children.flatMap((child) => {
      if (child.type === 'text') return cut(child.value ?? '')
      visit(child)
      return [child]
    })
  }
  visit(tree)
}

function Markdown({
  children,
  variant = 'reply',
  names,
  className,
  style,
  xstyle,
}: {
  /** the markdown source, as written */
  children: string
  /** names that are more than words, and how each is drawn where it stands in the text */
  names?: { readonly all: readonly string[]; readonly draw: (index: number) => React.ReactNode }
  /** a reply in a conversation, or a document read from top to bottom */
  variant?: 'reply' | 'document'
  /** the formal StyleX extension seat */
  xstyle?: stylex.StyleXStyles
  /** legacy interop hatch */
  className?: string
  style?: React.CSSProperties
}) {
  const whole = variant === 'document'
  const all = names?.all ?? NO_NAMES
  const plugins = useMemo(
    () => (all.some((name) => name !== '') ? [parted(all)] : []),
    // a list that says the same is the same list
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all.join('\n')],
  )
  return (
    <div
      data-slot="markdown"
      {...seatOf(stylex.props(whole ? doc.root : styles.root, xstyle), className, style)}
    >
      <Names value={names?.draw}>
        <ReactMarkdown
          remarkPlugins={whole ? documentPlugins : extended}
          rehypePlugins={plugins}
          components={whole ? documentComponents : components}
        >
          {children}
        </ReactMarkdown>
      </Names>
    </div>
  )
}

export { Markdown }
