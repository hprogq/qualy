import { Effect } from 'effect'
import { describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import FrontFigures from '../src/client/FrontFigures.tsx'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'
import * as m from '#messages'

// What the first page of the library says of the charters and the
// dictionaries in the hand: what waits there, or how many there are.

const told = async (
  navigationId: string,
  pending: { readonly all: number; readonly due: number } = { all: 0, due: 0 },
) => {
  const own = { all: 12, units: [], offered: 0, pending }
  const charters = vi.fn(() => Effect.succeed(own))
  const dictionaries = vi.fn(() => Effect.succeed({ ...own, all: 4 }))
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
    const { dictionaries } = await told(at, { all: 3, due: 0 })
    await expect.poll(says).toBe('12')
    expect(dictionaries).not.toHaveBeenCalled()
  })

  it('is what was brought in as soon as any of it waits, as the page counts it', async () => {
    await told(at, { all: 6, due: 5 })
    await expect.poll(says).toBe(m.pending_many({ count: 6 }))
  })
})

describe('beside the dictionaries', () => {
  const at = 'assessment-basis/dictionaries/nav'

  it('is how many come to the reader while nothing waits', async () => {
    const { charters } = await told(at)
    await expect.poll(says).toBe('4')
    expect(charters).not.toHaveBeenCalled()
  })

  it('is what nobody has published yet', async () => {
    await told(at, { all: 3, due: 3 })
    await expect.poll(says).toBe(m.dictionaries_pendingMany({ count: 3 }))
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
