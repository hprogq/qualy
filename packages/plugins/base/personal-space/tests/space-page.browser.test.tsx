import { Effect } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { emptyManifest, renderScreen } from '@qualy/testkit/browser'
// the host's stylesheet, because a screen asserted unstyled is a screen nobody sees
import '../../../../../apps/web/src/app.css'
import SpacePage from '../src/client/SpacePage.tsx'

// The files of one's own: how much room they take, which there are, and that
// what is deleted is asked about first and gone at once.

const MB = 1024 * 1024
const file = (n: number, size = MB) => ({
  id: `0193a9e2-7c4b-7d10-8f3e-1a2b3c4d5e${String(10 + n)}`,
  name: `材料${String(n)}.pdf`,
  size,
  uploadedAt: '2026-12-30T02:00:00.000Z',
})
const space = { used: 300 * MB, room: 1024 * MB, uploaded: 2 * MB, uploads: 3072 * MB, days: 30 }
const show = async (over: Record<string, unknown> = {}, files = [file(1), file(2, 2 * MB)]) => {
  let there = files
  const removeOwnFiles = vi.fn(({ payload: { ids } }: { payload: { ids: readonly string[] } }) =>
    Effect.sync(() => {
      const gone = there.filter(({ id }) => ids.includes(id))
      there = there.filter(({ id }) => !ids.includes(id))
      return { files: gone.length, bytes: gone.reduce((sum, { size }) => sum + size, 0) }
    }),
  )
  const listOwnFiles = vi.fn(({ query }: { query: { q?: string; order?: string } }) =>
    Effect.sync(() => {
      const items = there.filter(({ name }) => name.includes(query.q ?? ''))
      return { items, total: items.length, page: 1, pageSize: 20 }
    }),
  )
  await renderScreen({
    route: '/account/space',
    routes: [{ path: '/account/space', element: <SpacePage /> }],
    client: {
      app: { getManifest: () => Effect.succeed({ ...emptyManifest(), identity: 'reader' }) },
      personalSpace: {
        getOwnSpace: () => Effect.succeed(space),
        listOwnFiles,
        removeOwnFiles,
        ...over,
      },
    },
  })
  return { removeOwnFiles, listOwnFiles }
}

afterEach(() => page.viewport(1280, 800))

describe('the personal space', () => {
  it('says how much of it is taken, and leads to each file', async () => {
    await show()
    const room = page.getByTestId('space-room')
    await expect.element(room).toMatchTextContent('300 MB')
    await expect.element(room).toMatchTextContent('共 1 GB')
    await expect.element(room).toMatchTextContent('最近 30 天上传 2 MB，上限 3 GB')
    await expect.element(room.getByRole('meter')).toHaveAttribute('aria-valuenow', '29')
    await expect
      .element(page.getByRole('link', { name: '材料1.pdf' }))
      .toHaveAttribute('href', expect.stringContaining(file(1).id))
  })

  it('asks before one is deleted, and deletes several together', async () => {
    const { removeOwnFiles } = await show({}, [file(1), file(2), file(3)])
    await page.getByRole('button', { name: '删除材料1.pdf' }).click()
    await expect.element(page.getByText('删除“材料1.pdf”？')).toBeVisible()
    expect(removeOwnFiles).not.toHaveBeenCalled()
    await page.getByRole('alertdialog').getByRole('button', { name: '删除', exact: true }).click()
    await expect.element(page.getByText('已删除 1 个文件，释放 1 MB')).toBeVisible()
    await expect.element(page.getByRole('link', { name: '材料1.pdf' })).not.toBeInTheDocument()

    await page.getByRole('checkbox', { name: /材料2/ }).click()
    await page.getByRole('checkbox', { name: /材料3/ }).click()
    await expect.element(page.getByText('已选择 2 个文件')).toBeVisible()
    await page.getByRole('button', { name: '删除', exact: true }).click()
    await expect.element(page.getByText('删除所选的 2 个文件？')).toBeVisible()
    await page.getByRole('alertdialog').getByRole('button', { name: '删除', exact: true }).click()
    await expect.element(page.getByText('暂无文件')).toBeVisible()
    expect(removeOwnFiles.mock.calls.at(-1)![0].payload.ids).toHaveLength(2)
  })

  it('is searched and put in order by the server, and works in a hand', async () => {
    await page.viewport(390, 820)
    const { listOwnFiles } = await show()
    await page.getByRole('searchbox').fill('材料2')
    await expect.element(page.getByRole('link', { name: '材料1.pdf' })).not.toBeInTheDocument()
    await page.getByRole('radio', { name: '占用最大' }).click()
    await vi.waitFor(() =>
      expect(listOwnFiles).toHaveBeenLastCalledWith(
        expect.objectContaining({
          query: expect.objectContaining({ q: '材料2', order: 'largest', page: '1' }),
        }),
      ),
    )
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390)
  })
})
