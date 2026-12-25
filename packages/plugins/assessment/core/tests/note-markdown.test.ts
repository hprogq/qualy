import { describe, expect, it } from 'vitest'
import {
  type Block,
  type Inline,
  parseInline,
  parseNote,
  writeNote,
} from '../src/client/batch/note-markdown.ts'

// A batch note is written by the batch's managers and read by everybody in
// the round, so what its markup may become is fixed here: paragraphs, lists,
// bold and links to the web or a mailbox, and every other thing as the text
// it was typed as.

describe('the batch note markup', () => {
  it('reads paragraphs with their line breaks, and both kinds of list', () => {
    expect(
      parseNote('第一段\n第一段第二行\n\n- 身份证\n- 成绩单\n  (盖章)\n\n3. 填报\n4. 提交'),
    ).toEqual([
      {
        kind: 'paragraph',
        lines: [[{ kind: 'text', text: '第一段' }], [{ kind: 'text', text: '第一段第二行' }]],
      },
      {
        kind: 'list',
        ordered: false,
        start: 1,
        items: [
          [[{ kind: 'text', text: '身份证' }]],
          [[{ kind: 'text', text: '成绩单' }], [{ kind: 'text', text: '(盖章)' }]],
        ],
      },
      {
        kind: 'list',
        ordered: true,
        start: 3,
        items: [[[{ kind: 'text', text: '填报' }]], [[{ kind: 'text', text: '提交' }]]],
      },
    ])
  })

  it('makes bold and links, and links only to the web or a mailbox', () => {
    expect(parseInline('请于**十月前**阅读[学校通知](https://example.edu/notice.pdf)')).toEqual([
      { kind: 'text', text: '请于' },
      { kind: 'strong', children: [{ kind: 'text', text: '十月前' }] },
      { kind: 'text', text: '阅读' },
      {
        kind: 'link',
        href: 'https://example.edu/notice.pdf',
        children: [{ kind: 'text', text: '学校通知' }],
      },
    ])
    expect(parseInline('[写信](mailto:office@example.edu)')[0]).toMatchObject({
      kind: 'link',
      href: 'mailto:office@example.edu',
    })
    for (const unsafe of [
      '[点我](javascript:alert(1))',
      '[点我](data:text/html,x)',
      '[点我](//evil.example)',
      '[点我](/assessment/batches)',
    ]) {
      expect(parseInline(unsafe), unsafe).toEqual([{ kind: 'text', text: unsafe }])
    }
  })

  it('turns an address typed on its own into a link, without the punctuation after it', () => {
    expect(parseInline('详见 https://example.edu/a?b=1，截止十月。')).toEqual([
      { kind: 'text', text: '详见 ' },
      {
        kind: 'link',
        href: 'https://example.edu/a?b=1',
        children: [{ kind: 'text', text: 'https://example.edu/a?b=1' }],
      },
      { kind: 'text', text: '，截止十月。' },
    ])
    expect(parseInline('see https://example.edu/x.')[1]).toMatchObject({
      href: 'https://example.edu/x',
    })
  })

  it('leaves an image, a heading, raw markup and an unclosed mark as they were typed', () => {
    for (const typed of [
      '![海报](https://example.edu/p.png)',
      '# 标题',
      '<b>不是标记</b><script>alert(1)</script>',
      '**没有收尾',
      '\\*\\*不加粗\\*\\*',
    ]) {
      const [first] = parseInline(typed)
      expect(first?.kind, typed).toBe('text')
    }
    expect(parseInline('\\*\\*不加粗\\*\\*')).toEqual([{ kind: 'text', text: '**不加粗**' }])
  })
})

// The editor holds a note as blocks and stores it as text; what it stores has
// to read back as what was on the screen, whatever somebody typed.

describe('writing the batch note down', () => {
  const text = (value: string): Inline => ({ kind: 'text', text: value })
  const strong = (...children: Inline[]): Inline => ({ kind: 'strong', children })
  const link = (href: string, ...children: Inline[]): Inline => ({ kind: 'link', href, children })
  const paragraph = (...lines: Inline[][]): Block => ({ kind: 'paragraph', lines })
  const list = (ordered: boolean, start: number, ...items: Inline[][][]): Block => ({
    kind: 'list',
    ordered,
    start,
    items,
  })

  it('gives back every block it is given', () => {
    const note: Block[] = [
      paragraph([text('第一段')], [text('第二行，'), strong(text('加粗')), text('之后')]),
      list(false, 1, [[text('身份证')]], [[text('成绩单')], [text('(盖章)')]]),
      list(true, 3, [[text('填报')]], [[link('https://example.edu/a_%28b%29', text('提交'))]]),
      paragraph([strong(link('mailto:office@example.edu', text('写信')))]),
    ]
    expect(parseNote(writeNote(note))).toEqual(note)
    expect(writeNote(note)).toBe(
      [
        '第一段\n第二行，**加粗**之后',
        '- 身份证\n- 成绩单\n  (盖章)',
        '3. 填报\n4. [提交](https://example.edu/a_%28b%29)',
        '**[写信](mailto:office@example.edu)**',
      ].join('\n\n'),
    )
  })

  it('keeps words that look like markup as words', () => {
    for (const typed of [
      '- 不是列表',
      '12. 也不是',
      '* 星号',
      '**没有加粗**',
      '*',
      '***',
      '[方括号](https://example.edu)',
      'C:\\*目录\\',
      '\\- 反斜线',
      '![海报](https://example.edu/p.png)',
    ]) {
      const note = [paragraph([text(typed)])]
      const back = parseNote(writeNote(note))
      expect(back, typed).toHaveLength(1)
      // an address typed inside the words is read as a link; the words are the same
      const words = (parts: readonly Inline[]): string =>
        parts.map((part) => (part.kind === 'text' ? part.text : words(part.children))).join('')
      expect(back[0]!.kind, typed).toBe('paragraph')
      expect(words((back[0] as Extract<Block, { kind: 'paragraph' }>).lines[0]!), typed).toBe(typed)
    }
  })

  it('says an address on its own as it is, and drops what holds nothing', () => {
    expect(
      writeNote([paragraph([link('https://example.edu/a', text('https://example.edu/a'))])]),
    ).toBe('https://example.edu/a')
    expect(
      writeNote([
        paragraph([]),
        paragraph([text('上')], [text(' ')], [text('下')]),
        list(false, 1, [[text('')]]),
      ]),
    ).toBe('上\n\n下')
  })

  it('reads back whatever is put together from its parts', () => {
    // a small generator with a fixed seed: the shapes are many, the failures repeatable
    let seed = 20261225
    const next = (below: number) => {
      seed = (seed * 48271) % 2147483647
      return seed % below
    }
    const pieces = [
      '证明',
      '*',
      '**',
      '[',
      ']',
      '(',
      ')',
      '\\',
      '- ',
      '1. ',
      ' ',
      'a.b',
      '!',
      '。',
      '+',
    ]
    const words = () =>
      Array.from({ length: 1 + next(4) }, () => pieces[next(pieces.length)]!).join('')
    const run = (): Inline => {
      const kind = next(5)
      if (kind === 0) return strong(text(words()))
      if (kind === 1) return link('https://example.edu/x', text(words()))
      return text(words())
    }
    /** neighbours of one kind are one run, and a line neither begins nor ends in spaces */
    const line = (): Inline[] => {
      const parts: Inline[] = [text('起')]
      for (let n = next(4); n >= 0; n -= 1) {
        const part = run()
        if (part.kind === 'text' && parts.at(-1)!.kind === 'text') {
          const last = parts.pop() as Extract<Inline, { kind: 'text' }>
          parts.push(text(last.text + part.text))
        } else if (part.kind === parts.at(-1)!.kind) parts.push(text('间'), part)
        else parts.push(part)
      }
      return parts.at(-1)!.kind === 'text'
        ? [
            ...parts.slice(0, -1),
            text(`${(parts.at(-1) as Extract<Inline, { kind: 'text' }>).text}终`),
          ]
        : [...parts, text('终')]
    }
    for (let round = 0; round < 2000; round += 1) {
      const note: Block[] = Array.from({ length: 1 + next(3) }, () =>
        next(2) === 0
          ? paragraph(...Array.from({ length: 1 + next(3) }, line))
          : list(next(2) === 0, 1, ...Array.from({ length: 1 + next(3) }, () => [line(), line()])),
      )
      expect(parseNote(writeNote(note)), writeNote(note)).toEqual(note)
    }
  })
})
