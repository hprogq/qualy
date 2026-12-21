'use client'

import type * as React from 'react'
import * as stylex from '@stylexjs/stylex'
import ReactMarkdown, { type Components } from 'react-markdown'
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
    paddingInlineStart: '1.3em',
  },
  item: { marginBlock: '0.15em' },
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

const components: Components = {
  p: ({ children }) => <p {...stylex.props(styles.p)}>{children}</p>,
  h1: ({ children }) => <h3 {...stylex.props(styles.heading)}>{children}</h3>,
  h2: ({ children }) => <h3 {...stylex.props(styles.heading)}>{children}</h3>,
  h3: ({ children }) => <h4 {...stylex.props(styles.heading)}>{children}</h4>,
  h4: ({ children }) => <h4 {...stylex.props(styles.heading)}>{children}</h4>,
  h5: ({ children }) => <h4 {...stylex.props(styles.heading)}>{children}</h4>,
  h6: ({ children }) => <h4 {...stylex.props(styles.heading)}>{children}</h4>,
  ul: ({ children }) => <ul {...stylex.props(styles.list)}>{children}</ul>,
  ol: ({ children, start }) => (
    <ol start={start} {...stylex.props(styles.list)}>
      {children}
    </ol>
  ),
  li: ({ children }) => <li {...stylex.props(styles.item)}>{children}</li>,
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
}

const plugins = [remarkGfm]

function Markdown({
  children,
  className,
  style,
  xstyle,
}: {
  /** the markdown source, as written */
  children: string
  /** the formal StyleX extension seat */
  xstyle?: stylex.StyleXStyles
  /** legacy interop hatch */
  className?: string
  style?: React.CSSProperties
}) {
  return (
    <div data-slot="markdown" {...seatOf(stylex.props(styles.root, xstyle), className, style)}>
      <ReactMarkdown remarkPlugins={plugins} components={components}>
        {children}
      </ReactMarkdown>
    </div>
  )
}

export { Markdown }
