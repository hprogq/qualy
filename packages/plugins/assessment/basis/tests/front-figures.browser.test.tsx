import { Effect } from 'effect'
import { describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import type { DictionariesOverview, Overview } from '../src/client/api.ts'
import FrontFigures from '../src/client/FrontFigures.tsx'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'
import * as m from '#messages'

// What the first page of the library says of the charters and the
// dictionaries in the hand: what waits there, or how many there are.

const NOTHING = { all: 0, attention: 0, reading: 0, proofreading: 0, ready: 0 }

const told = async (
  navigationId: string,
  {
    inHand = {},
    waiting = {},
  }: {
    readonly inHand?: Partial<Overview['inHand']>
    readonly waiting?: Partial<DictionariesOverview['waiting']>
  } = {},
) => {
  const own = { all: 12, units: [], offered: 0 }
  const charters = vi.fn(() => Effect.succeed({ ...own, inHand: { ...NOTHING, ...inHand } }))
  const dictionaries = vi.fn(() =>
    Effect.succeed({ ...own, all: 4, waiting: { repeated: 0, unpublished: 0, ...waiting } }),
  )
  await renderScreen({
    client: fakeClient({
      app: { getManifest: () => Effect.succeed(emptyManifest()) },
      assessmentBasis: { charterOverview: charters, dictionaryOverview: dictionaries },
    }),
    children: (
      <p data-testid="figure">
        <FrontFigures context={{ navigationId }} />
      </p>
    ),
  })
  return { charters, dictionaries }
}
const says = () => page.getByTestId('figure').element().textContent

describe('beside the charters', () => {
  const at = 'assessment-basis/charters/nav'

  it('is how many come to the reader while nothing waits, whatever is still being read', async () => {
    const { dictionaries } = await told(at, { inHand: { all: 3, reading: 3 } })
    await expect.poll(says).toBe('12')
    expect(dictionaries).not.toHaveBeenCalled()
  })

  it.each([
    [{ attention: 2, proofreading: 5, ready: 1 }, () => m.imports_dueMany({ count: 2 })],
    [{ proofreading: 5, ready: 1 }, () => m.imports_proofMany({ count: 5 })],
    [{ ready: 1 }, () => m.imports_readyMany({ count: 1 })],
  ])('is the first thing there is to do where files wait: %o', async (inHand, words) => {
    await told(at, { inHand })
    await expect.poll(says).toBe(words())
  })
})

describe('beside the dictionaries', () => {
  const at = 'assessment-basis/dictionaries/nav'

  it('is how many come to the reader while nothing waits', async () => {
    const { charters } = await told(at)
    await expect.poll(says).toBe('4')
    expect(charters).not.toHaveBeenCalled()
  })

  it.each([
    [{ repeated: 1, unpublished: 3 }, () => m.dictionaries_repeatedMany({ count: 1 })],
    [{ unpublished: 3 }, () => m.dictionaries_unpublishedMany({ count: 3 })],
  ])('is what is not in order yet: %o', async (waiting, words) => {
    await told(at, { waiting })
    await expect.poll(says).toBe(words())
  })
})

describe('beside anything else', () => {
  it('is nothing, and nothing is asked for', async () => {
    const { charters, dictionaries } = await told('settings/terminology/nav')
    await expect.poll(says).toBe('')
    expect(charters).not.toHaveBeenCalled()
    expect(dictionaries).not.toHaveBeenCalled()
  })
})
