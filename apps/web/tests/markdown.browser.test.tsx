import { describe, expect, it } from 'vitest'
import { render } from 'vitest-browser-react'
import { Markdown } from '@qualy/ui/markdown'
import { UiProvider } from '@qualy/ui/provider'
import '../src/app.css'

// Markdown somebody else wrote - a model's reply - drawn as the product's
// own elements, and nothing in it able to reach past the text: raw HTML
// stays characters, a script link loses its address, and an image is never
// requested, because drawing it would send its URL off without a click.

const show = (source: string) =>
  render(
    <UiProvider scheme="light">
      <Markdown>{source}</Markdown>
    </UiProvider>,
  )

describe('Markdown', () => {
  it('draws emphasis, lists, code and tables as elements', async () => {
    const view = await show(
      [
        'Created **one draft**.',
        '',
        '- merged count',
        '- capped at `-6`',
        '',
        '1. first',
        '',
        '| case | expected |',
        '| --- | --- |',
        '| four absences | -2 |',
      ].join('\n'),
    )
    const root = view.container.querySelector('[data-slot="markdown"]')!
    expect(root.querySelector('strong')?.textContent).toBe('one draft')
    expect(root.querySelectorAll('ul li')).toHaveLength(2)
    expect(getComputedStyle(root.querySelector('ul li')!).listStyleType).toBe('disc')
    expect(getComputedStyle(root.querySelector('ol li')!).listStyleType).toBe('decimal')
    expect(root.querySelector('code')?.textContent).toBe('-6')
    expect(root.querySelector('td')?.textContent).toBe('four absences')
    expect(root.textContent).not.toContain('**')
  })

  it('takes words for heavy that were meant to be, where a language has no blanks', async () => {
    const view = await show(
      '**每年不少于 90 学时。**其中公共科目 30 学时，`**不变**`，2 ** 3 ** 4。',
    )
    const heavy = [...view.container.querySelectorAll('strong')].map((one) => one.textContent)
    expect(heavy).toEqual(['每年不少于 90 学时。'])
    expect(view.container.querySelector('[data-slot="markdown"]')?.textContent).toBe(
      '每年不少于 90 学时。其中公共科目 30 学时，**不变**，2 ** 3 ** 4。',
    )
  })

  it('draws a name its own way wherever it stands, the longer of two that begin alike', async () => {
    const view = await render(
      <UiProvider scheme="light">
        <Markdown
          names={{ all: ['第一条', '第一条第二款'], draw: (index) => <mark>{`<${index}>`}</mark> }}
        >
          {'按**第一条第二款**和第一条，`第一条`与[第一条](https://example.test)不算。'}
        </Markdown>
      </UiProvider>,
    )
    const said = view.container.querySelector('[data-slot="markdown"]')?.textContent
    expect(said).toBe('按<1>和<0>，第一条与第一条不算。')
    expect(view.container.querySelector('strong mark')?.textContent).toBe('<1>')
  })

  it('puts figures under one another at the ends of their columns', async () => {
    const view = await show(
      [
        '| 级别 | 第一名 | 备注 |',
        '| --- | --- | --- |',
        '| 国家级 | 3 | 集体减半 |',
        '| 市级 | 0.8 | |',
      ].join('\n'),
    )
    const ends = [...view.container.querySelectorAll('tbody tr:first-child td')].map(
      (cell) => getComputedStyle(cell).textAlign,
    )
    expect(ends).toEqual(['start', 'end', 'start'])
  })

  it('draws the last letters of what is being written as not dry yet, and nothing between cells', async () => {
    const source = ['| 级别 | 第一名 |', '| --- | --- |', '| 国家级 | 3 |'].join('\n')
    const wet = (beyond: number, words: string) => (
      <UiProvider scheme="light">
        <Markdown wet={beyond}>{words}</Markdown>
      </UiProvider>
    )
    const view = await render(wet(0, source))
    // a letter in a table stands in one of its cells
    for (const one of view.container.querySelectorAll('table [style*="--dry"]'))
      expect(one.closest('th, td')).not.toBeNull()
    await view.rerender(wet(0, '从第二名起，每降一个名次递减 0.2 分，集体项目减半'))
    const drying = [...view.container.querySelectorAll<HTMLElement>('[style*="--dry"]')]
    expect(drying.length).toBeGreaterThan(3)
    // the driest first, and the text itself as it was
    const dry = drying.map((one) => Number(one.style.getPropertyValue('--dry')))
    expect(dry).toEqual(dry.toSorted((a, b) => b - a))
    expect(view.container.querySelector('[data-slot="markdown"]')?.textContent).toBe(
      '从第二名起，每降一个名次递减 0.2 分，集体项目减半',
    )
    // past the end of a text, that dries as well
    await view.rerender(wet(40, '从第二名起，每降一个名次递减 0.2 分，集体项目减半'))
    expect(view.container.querySelectorAll('[style*="--dry"]')).toHaveLength(0)
  })

  it('leaves a range written with a tilde as it is', async () => {
    const view = await show('Each time 2~5, over the year 10~20. ~~Three~~ four at most.')
    const root = view.container.querySelector('[data-slot="markdown"]')!
    expect(root.textContent).toBe('Each time 2~5, over the year 10~20. Three four at most.')
    expect([...root.querySelectorAll('del')].map((one) => one.textContent)).toEqual(['Three'])
  })

  it('counts a list by the numbers it was written with', async () => {
    const numbers = async (source: string) => {
      const view = await show(source)
      const items = [...view.container.querySelectorAll('ol > li')] as HTMLLIElement[]
      return items.map((one) => [one.textContent, one.value])
    }
    expect(await numbers('3. third clause\n5. fifth clause\n6. sixth clause')).toEqual([
      ['third clause', 3],
      ['fifth clause', 5],
      ['sixth clause', 6],
    ])
    // every item written as the first is how a list asks to be counted
    expect((await numbers('1. one\n1. two')).map(([, value]) => value)).toEqual([1, 0])
  })

  it('keeps raw html as text and never requests an image', async () => {
    const view = await show(
      '<img src="https://example.invalid/a.png" onerror="alert(1)">\n\n![receipt](https://example.invalid/leak?q=1)',
    )
    const root = view.container.querySelector('[data-slot="markdown"]')!
    expect(root.querySelector('img')).toBeNull()
    expect(root.textContent).toContain('receipt')
  })

  it('strips a script address from a link', async () => {
    const view = await show('[open](javascript:alert(1)) and [docs](https://example.invalid/d)')
    const links = [...view.container.querySelectorAll('a')]
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['', 'https://example.invalid/d'])
    expect(links[1]?.getAttribute('rel')).toBe('noreferrer noopener')
  })
})

describe('a document in Markdown', () => {
  it('hangs the numbers of its clauses without losing a word', async () => {
    const source = [
      '# Agreement',
      'Version: 1',
      '## 1. Scope',
      '1.1 The following **terms** apply:',
      '（1）**Institution**: whoever runs it.',
      'It may also be the operator.',
      '1.2 Nothing else applies.',
      'Not even this.',
      '## Annex',
      '| Item | Note |\n| --- | --- |\n| Operator | Somebody |',
    ].join('\n\n')
    const view = await render(
      <UiProvider scheme="light">
        <Markdown variant="document">{source}</Markdown>
      </UiProvider>,
    )
    const root = view.container.querySelector('[data-slot="markdown"]')!
    const lines = [...root.querySelectorAll('p')]
    const start = (words: string) => {
      const p = lines.find((x) => x.textContent?.includes(words))!
      const range = document.createRange()
      const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT)
      let node: Node | null = walker.nextNode()
      while (node && !words.startsWith((node.textContent ?? '').trim().slice(0, 3)))
        node = walker.nextNode()
      range.selectNode(node ?? p)
      return Math.round(range.getBoundingClientRect().left)
    }
    expect(lines.map((p) => p.textContent)).toEqual([
      'Version: 1',
      '1.1 The following terms apply:',
      '（1）Institution: whoever runs it.',
      'It may also be the operator.',
      '1.2 Nothing else applies.',
      'Not even this.',
    ])
    // a paragraph without a number stands under the words it continues
    expect(start('It may also')).toBe(start('Institution'))
    expect(start('Not even')).toBe(start('Nothing else'))
    expect(start('Institution')).toBeGreaterThan(start('Nothing else'))
    expect(root.querySelector('th')?.getAttribute('scope')).toBe('row')
    expect(root.querySelectorAll('tr')).toHaveLength(1)
  })

  it('lays names beside values, without rules, where a table has nothing in its head', async () => {
    const view = await render(
      <UiProvider scheme="light">
        <Markdown variant="document">
          {'| | |\n| --- | --- |\n| Reads | Drafts |\n\n| Item | Note |\n| --- | --- |\n| A | B |'}
        </Markdown>
      </UiProvider>,
    )
    const [sheet, table] = [...view.container.querySelectorAll('table')]
    expect(sheet!.textContent).toBe('ReadsDrafts')
    const rule = (one: Element) => getComputedStyle(one.querySelector('td')!).borderBottomWidth
    expect(rule(sheet!)).toBe('0px')
    expect(rule(table!)).not.toBe('0px')
    // the box it may scroll sideways in is no shorter than it is
    const box = sheet!.parentElement!
    expect(box.scrollHeight).toBe(box.clientHeight)
  })
})
