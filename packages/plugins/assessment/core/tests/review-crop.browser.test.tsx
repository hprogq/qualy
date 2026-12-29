import type { ReadReference } from '@qualy/plugin-storage/content'
import { afterEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { AttachmentScope } from '../src/client/entry/AttachmentScope.tsx'
import { Crop } from '../src/client/review/bench/Crop.tsx'
import type { Place } from '../src/client/review/bench/crop.ts'
import { DEFAULT_VIEWPORT, FILES, NO_HINTS, openScene, withFiles } from './support/bench.tsx'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The place in the material a hint speaks of, where the whole of the paper
// has no room: cut out of its picture, large enough to be read.

afterEach(() => page.viewport(DEFAULT_VIEWPORT.width, DEFAULT_VIEWPORT.height))

const ID = '11111111-1111-4111-8111-111111111111'
const spotOf = (place: Place | null, id = ID) => ({
  attachmentId: id,
  page: 1,
  place,
  words: '省级一等奖',
})

const pictureOf = (width: number, height: number): string => {
  const canvas = document.createElement('canvas')
  Object.assign(canvas, { width, height })
  canvas.getContext('2d')!.fillRect(0, 0, width, height)
  return canvas.toDataURL('image/png')
}

/** a crop as wide as a phone has room for, of a picture of that size */
const cut = async (size: readonly [number, number], places: readonly Place[], wide = 358) => {
  const picture = pictureOf(...size)
  await renderScreen({
    client: fakeClient({
      app: {
        getManifest: { ...emptyManifest(), viewer: 'authenticated' as const, identity: 'reader' },
      },
    }),
    children: (
      <AttachmentScope
        files={[
          { id: ID, filename: 'a.png', declaredMime: 'image/png', size: '9', status: 'bound' },
        ]}
        context={{ contentUrl: () => picture } as unknown as ReadReference}
      >
        <div style={{ width: wide }}>
          <Crop spots={places.map((place) => spotOf(place))} tone="odd" />
        </div>
      </AttachmentScope>
    ),
  })
  await expect.poll(() => document.querySelectorAll('[data-spot]').length).toBe(places.length)
  const box = (one: Element) => one.getBoundingClientRect()
  return {
    window: box(page.getByTestId('crop').element()),
    paper: box(document.querySelector('[data-testid="crop"] img')!),
    spots: [...document.querySelectorAll('[data-spot]')].map(box),
  }
}

const inside = (one: DOMRect, room: DOMRect) =>
  one.left >= room.left - 1 &&
  one.right <= room.right + 1 &&
  one.top >= room.top - 1 &&
  one.bottom <= room.bottom + 1

describe('a place cut out of its paper', () => {
  it.each([
    ['in the middle', [1600, 1130], [[300, 450, 700, 510]]],
    [
      'two lines under each other',
      [1600, 1130],
      [
        [160, 335, 700, 362],
        [160, 368, 420, 395],
      ],
    ],
    ['in the last corner', [1600, 1130], [[860, 955, 985, 985]]],
    ['of a sheet that stands', [1240, 1754], [[90, 40, 520, 62]]],
  ] as const)('is all there and can be read: %s', async (_, size, places) => {
    const { window, paper, spots } = await cut(size, places)
    for (const spot of spots) expect(inside(spot, window)).toBe(true)
    // large enough for a line to be read, and no larger than there is anything to see around it
    // (a mark is six points taller than the line it is drawn around)
    expect(spots[0]!.height).toBeGreaterThan(17)
    expect(spots[0]!.height).toBeLessThan(60)
    // the picture fills the window to every edge
    expect(inside(window, paper)).toBe(true)
  })

  it('shows the first of places that lie far apart', async () => {
    const { window, spots } = await cut(
      [1240, 1754],
      [
        [100, 100, 400, 120],
        [600, 900, 900, 920],
      ],
    )
    expect(inside(spots[0]!, window)).toBe(true)
    expect(inside(spots[1]!, window)).toBe(false)
  })

  it('is not blown up out of a picture that has no more to show', async () => {
    const { window, paper } = await cut([400, 280], [[480, 480, 520, 500]])
    expect(paper.width).toBeLessThanOrEqual(601)
    expect(inside(window, paper)).toBe(true)
  })
})

describe('the place under a field', () => {
  const hinted = (id: string, note: string | null = null) => ({
    ...NO_HINTS,
    fields: [
      {
        field: 'level',
        says: 'differs' as const,
        found: '省部级',
        note,
        at: [spotOf([100, 200, 400, 240], id)],
      },
    ],
  })
  const level = () => document.querySelector<HTMLElement>('[data-field="level"]')!
  const [first] = FILES
  const claim = (declaredMime: string) =>
    withFiles({ files: FILES.map((file) => ({ ...file, declaredMime })) })

  it('is there on a phone, and leads to the paper', async () => {
    await page.viewport(390, 844)
    await openScene({ reviews: [claim('image/png')], hints: hinted(first!.id) })
    await expect.poll(() => level().querySelector('[data-testid="crop"]')).not.toBeNull()
    await page.getByTestId('crop').click()
    await expect.element(page.getByTestId('papers-sheet')).toBeVisible()
  })

  it('is not there on a desk, where the paper lies beside it, nor of a document', async () => {
    await page.viewport(1440, 900)
    const view = await openScene({ reviews: [claim('image/png')], hints: hinted(first!.id) })
    await expect.poll(() => level().dataset['odd']).toBe('true')
    expect(document.querySelector('[data-testid="crop"]')).toBeNull()
    await view.unmount()
    await page.viewport(390, 844)
    await openScene({ reviews: [claim('application/pdf')], hints: hinted(first!.id) })
    await expect.poll(() => level().dataset['odd']).toBe('true')
    expect(document.querySelector('[data-testid="crop"]')).toBeNull()
  })

  it('comes with the whole of a long note, beside its column', async () => {
    await page.viewport(1440, 900)
    const note = '材料列有多人，其中没有申报人，请核对参赛名单与证书是否为同一支队伍。'.repeat(3)
    await openScene({ reviews: [claim('image/png')], hints: hinted(first!.id, note) })
    await page.getByRole('button', { name: '展开', exact: true }).first().click()
    const window = page.getByRole('dialog')
    await expect.element(window.getByText('省部级')).toBeVisible()
    await expect.element(window.getByText('第 1 份材料')).toBeVisible()
    await expect.element(window.getByTestId('crop')).toBeVisible()
    // it stands clear of the column it came out of
    expect(window.element().getBoundingClientRect().left).toBeGreaterThan(
      level().getBoundingClientRect().right,
    )
    await window.getByRole('button', { name: '在材料中查看' }).click()
    await expect.element(window).not.toBeInTheDocument()
    expect(level().getAttribute('aria-current')).toBe('true')
    // and a key shuts it
    await page.getByRole('button', { name: '展开', exact: true }).first().click()
    await expect.element(window).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.element(window).not.toBeInTheDocument()
  })
})
