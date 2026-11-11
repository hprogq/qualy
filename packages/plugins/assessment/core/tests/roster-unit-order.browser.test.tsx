import { describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { Effect } from 'effect'
import { RosterUnitTree } from '../src/client/roster/RosterUnitTree.tsx'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

describe('roster organization order', () => {
  it.each([
    ['zh-CN', ['Qualy', '软件工程', '大数据管理与应用', '信息管理与信息系统']],
    ['en-US', ['Qualy', '软件工程', '信息管理与信息系统', '大数据管理与应用']],
  ] as const)('uses the shared sibling order in a %s document', async (locale, expected) => {
    await renderScreen({
      locale,
      client: fakeClient({ app: { getManifest: () => Effect.succeed(emptyManifest()) } }),
      children: (
        <RosterUnitTree
          units={[
            { id: 'root', name: 'Qualy', parentId: null },
            { id: 'information', name: '信息管理与信息系统', parentId: 'root', sortOrder: 1 },
            { id: 'data', name: '大数据管理与应用', parentId: 'root', sortOrder: 1 },
            { id: 'software', name: '软件工程', parentId: 'root', sortOrder: 0 },
          ]}
          selected=""
          scope="subtree"
          loading={false}
          bare={false}
          onSelect={() => {}}
          onScope={() => {}}
        />
      ),
    })
    await expect
      .poll(() =>
        page
          .getByRole('button')
          .elements()
          .map((button) => button.textContent?.trim() ?? '')
          .filter((name) => (expected as readonly string[]).includes(name)),
      )
      .toEqual(expected)
  })
})
