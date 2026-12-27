import { execFileSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { shapeOf, type OrgNode } from '../src/client/shape.ts'

const node = (id: string, name: string, parentId: string | null): OrgNode => ({
  id,
  name,
  parentId,
  orgTypeId: 'unit',
  depth: parentId === null ? 0 : 1,
  sortOrder: 0,
  manageable: true,
  subtreeManageable: true,
  subtreeVisible: true,
})

const input = {
  rootIds: ['root'],
  nodes: [
    node('root', 'Qualy', null),
    node('information', '信息管理与信息系统', 'root'),
    node('data', '大数据管理与应用', 'root'),
    node('computer', '计算机科学与技术', 'root'),
    node('software', '软件工程', 'root'),
  ],
  types: [],
  rules: [],
  headcounts: null,
}

describe('organization sibling order', () => {
  it.each([
    ['zh-CN', ['data', 'computer', 'software', 'information']],
    ['en-US', ['information', 'data', 'computer', 'software']],
  ] as const)('keeps the %s document order when the host language changes', (locale, expected) => {
    const moduleUrl = new URL('../src/client/shape.ts', import.meta.url).href
    const source = `
      import { shapeOf } from ${JSON.stringify(moduleUrl)};
      const shape = shapeOf(${JSON.stringify({ ...input, locale })});
      console.log(JSON.stringify({
        host: new Intl.Collator().resolvedOptions().locale,
        children: shape.childrenOf.get('root').map(node => node.id),
      }));
    `
    for (const host of ['en-US', 'zh-CN']) {
      const output = execFileSync(process.execPath, ['--input-type=module', '--eval', source], {
        encoding: 'utf8',
        env: { ...process.env, LANG: host, LC_ALL: host },
      })
      expect(JSON.parse(output)).toEqual({ host, children: expected })
    }
  })

  it('keeps an explicit organization position ahead of alphabetical order', () => {
    const shape = shapeOf({
      ...input,
      locale: 'zh-CN',
      nodes: input.nodes.map((item) => ({
        ...item,
        sortOrder: item.id === 'information' ? 0 : 1,
      })),
    })
    expect(shape.childrenOf.get('root')?.map((item) => item.id)).toEqual([
      'information',
      'data',
      'computer',
      'software',
    ])
  })

  it('uses the same order for visible roots and flat search results', () => {
    const shape = shapeOf({
      ...input,
      locale: 'zh-CN',
      rootIds: ['information', 'data'],
      nodes: [
        node('information', '信息管理与信息系统', null),
        node('data', '大数据管理与应用', null),
      ],
    })
    expect(shape.roots.map((item) => item.id)).toEqual(['data', 'information'])
    expect(shape.nodes.map((item) => item.id)).toEqual(['data', 'information'])
  })
})
