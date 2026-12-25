import { type Block, type Inline, leadsOut } from '../batch/note-markdown.ts'

// A note as the browser holds it while somebody edits it, and as blocks.
//
// The editor is the page's own editable element, so what stands in it is
// whatever a browser makes of typing, pasting and pressing a key. It is read
// by what each element is - a list, an item, bold, a link - and everything
// else about it is let go: a colour or a font that came along with something
// pasted never gets further than this.

interface Run {
  readonly text: string
  readonly bold: boolean
  readonly href: string | null
}

const BLOCKS = new Set([
  'ADDRESS',
  'ARTICLE',
  'BLOCKQUOTE',
  'DD',
  'DIV',
  'DL',
  'DT',
  'FIGURE',
  'FOOTER',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'HEADER',
  'LI',
  'MAIN',
  'P',
  'PRE',
  'SECTION',
  'TABLE',
  'TBODY',
  'TD',
  'TH',
  'THEAD',
  'TR',
])
/** what is in a page and is not words */
const SILENT = new Set(['HEAD', 'META', 'NOSCRIPT', 'SCRIPT', 'STYLE', 'TEMPLATE', 'TITLE'])
const HEADINGS = new Set(['B', 'STRONG', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6'])

const boldened = (element: Element): boolean | null => {
  const weight = (element as HTMLElement).style?.fontWeight ?? ''
  if (weight === 'bold' || weight === 'bolder' || Number(weight) >= 600) return true
  if (weight === 'normal' || (weight !== '' && Number(weight) < 600)) return false
  return HEADINGS.has(element.tagName) ? true : null
}

/** one line's runs as the note's own parts, neighbours of one kind made one */
const partsOf = (runs: readonly Run[]): Inline[] => {
  const words = runs.map((run) => ({ ...run, text: run.text.replaceAll('\u00a0', ' ') }))
  // the edges of a line are not drawn, and would come back as something else
  while (words.length > 0 && words[0]!.text.trimStart() === '') words.shift()
  while (words.length > 0 && words.at(-1)!.text.trimEnd() === '') words.pop()
  if (words.length === 0) return []
  words[0] = { ...words[0]!, text: words[0]!.text.trimStart() }
  words[words.length - 1] = { ...words.at(-1)!, text: words.at(-1)!.text.trimEnd() }

  const merged: Run[] = []
  for (const run of words) {
    if (run.text === '') continue
    const last = merged.at(-1)
    if (last !== undefined && last.bold === run.bold && last.href === run.href) {
      merged[merged.length - 1] = { ...last, text: last.text + run.text }
    } else merged.push(run)
  }
  const bolded = (some: readonly Run[]): Inline[] =>
    some.map((run) =>
      run.bold
        ? { kind: 'strong', children: [{ kind: 'text', text: run.text }] }
        : { kind: 'text', text: run.text },
    )
  const parts: Inline[] = []
  for (let at = 0; at < merged.length;) {
    const { href } = merged[at]!
    let end = at + 1
    while (end < merged.length && merged[end]!.href === href) end += 1
    const inside = bolded(merged.slice(at, end))
    if (href === null) parts.push(...inside)
    else parts.push({ kind: 'link', href, children: inside })
    at = end
  }
  return parts
}

/** lines being gathered, and the break a browser keeps at the end of a block, which is not one */
const linesOf = (lines: readonly (readonly Run[])[]): (readonly Inline[])[] => {
  const kept = lines.length > 1 && lines.at(-1)!.length === 0 ? lines.slice(0, -1) : lines
  return kept.map(partsOf)
}

const empty = (lines: readonly (readonly Inline[])[]): boolean =>
  lines.every((line) => line.length === 0)

/** what stands in the editor, or in something pasted, as the blocks of a note */
export const readNoteDom = (root: Node): Block[] => {
  const blocks: Block[] = []
  let lines: Run[][] | null = null
  const close = () => {
    const said = lines === null ? [] : linesOf(lines)
    lines = null
    if (!empty(said)) blocks.push({ kind: 'paragraph', lines: said })
  }
  const say = (run: Run) => {
    lines ??= [[]]
    // a line that was typed as one: the editor keeps spaces and breaks as they are
    run.text.split('\n').forEach((text, at) => {
      if (at > 0) lines!.push([])
      if (text !== '') lines!.at(-1)!.push({ ...run, text })
    })
  }
  const walk = (node: Node, marks: Omit<Run, 'text'>) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) {
        // the breaks and indents between the elements of pasted markup are its writer's
        const text = child.nodeValue ?? ''
        if (text.trim() === '' && text.includes('\n')) continue
        say({ ...marks, text })
        continue
      }
      if (child.nodeType !== 1) continue
      const element = child as Element
      const tag = element.tagName
      if (SILENT.has(tag)) continue
      if (tag === 'BR') {
        lines ??= [[]]
        lines.push([])
        continue
      }
      if (tag === 'UL' || tag === 'OL') {
        close()
        const items = itemsOf(element)
        if (items.length > 0) {
          const start = tag === 'OL' ? Number(element.getAttribute('start') ?? 1) : 1
          blocks.push({
            kind: 'list',
            ordered: tag === 'OL',
            start: Number.isInteger(start) && start >= 0 ? start : 1,
            items,
          })
        }
        continue
      }
      const bold = boldened(element)
      const href = tag === 'A' ? leadsOut(element.getAttribute('href') ?? '') : null
      const own = {
        bold: bold ?? marks.bold,
        href: href ?? marks.href,
      }
      if (BLOCKS.has(tag)) {
        close()
        walk(element, own)
        close()
      } else walk(element, own)
    }
  }
  walk(root, { bold: false, href: null })
  close()
  return blocks
}

/** the items of a list; one within another is carried on by its own items after it */
const itemsOf = (list: Element): (readonly (readonly Inline[])[])[] =>
  [...list.children].flatMap((child) => {
    if (child.tagName === 'UL' || child.tagName === 'OL') return itemsOf(child)
    const inside = readNoteDom(child)
    const own = inside.flatMap((block) => (block.kind === 'paragraph' ? block.lines : []))
    const under = inside.flatMap((block) => (block.kind === 'list' ? block.items : []))
    return [...(empty(own) ? [] : [own]), ...under]
  })

const escaped = (text: string): string =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')

const inlineHtml = (parts: readonly Inline[]): string =>
  parts
    .map((part) =>
      part.kind === 'text'
        ? escaped(part.text)
        : part.kind === 'strong'
          ? `<b>${inlineHtml(part.children)}</b>`
          : `<a href="${escaped(part.href)}">${inlineHtml(part.children)}</a>`,
    )
    .join('')

const linesHtml = (lines: readonly (readonly Inline[])[]): string =>
  lines.map(inlineHtml).join('<br>')

/** the blocks as the markup the editor holds; every word of it escaped */
export const noteHtml = (blocks: readonly Block[]): string =>
  blocks
    .map((block) =>
      block.kind === 'paragraph'
        ? `<p>${linesHtml(block.lines)}</p>`
        : `<${block.ordered ? `ol start="${block.start}"` : 'ul'}>${block.items
            .map((item) => `<li>${linesHtml(item)}</li>`)
            .join('')}</${block.ordered ? 'ol' : 'ul'}>`,
    )
    .join('')

/** the same for putting in the middle of a line: words on one line bring no paragraph with them */
export const insertedHtml = (blocks: readonly Block[]): string => {
  const [only, ...more] = blocks
  return more.length === 0 && only?.kind === 'paragraph' ? linesHtml(only.lines) : noteHtml(blocks)
}
