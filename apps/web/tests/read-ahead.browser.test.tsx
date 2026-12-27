import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { UiProvider } from '@qualy/ui/provider'
import {
  emptyComponentRegistry,
  type Manifest,
  RuntimeProvider,
  UiSlot,
  useReadAhead,
  useSlotsAhead,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import type { LoadSlotReference } from '@qualy/web-runtime/slot-reference'

// What a press is going to need, read before it.

const SLOT = { key: 'probe/side', cardinality: 'many' } as never
const manifest: Manifest = {
  viewer: 'authenticated',
  identity: 'probe-reader',
  layouts: [],
  pages: [],
  slots: {
    'probe/side': [
      { id: 'probe/one', order: 0 },
      { id: 'probe/two', order: 1 },
    ],
  },
  collections: {},
  context: {},
}

afterEach(() => {
  delete document.documentElement.dataset['locale']
})

const screen = (children: React.ReactNode, loadSlotReference?: LoadSlotReference) => {
  document.documentElement.dataset['locale'] = 'en-US'
  return render(
    <UiProvider scheme="light">
      <RuntimeProvider
        manifest={manifest}
        registry={emptyComponentRegistry()}
        loadSlotReference={loadSlotReference}
      >
        {children}
      </RuntimeProvider>
    </UiProvider>,
  )
}

it('shows an answer that was read ahead without asking for it a second time', async () => {
  const read = vi.fn(async () => 'the answer')
  const options = { queryKey: ['probe', 'read'], queryFn: read }
  function Answer() {
    return <p>{useQuery(options).data ?? 'waiting'}</p>
  }
  function Probe() {
    const ahead = useReadAhead()
    const queries = useQueryClient()
    const [open, setOpen] = useState(false)
    return (
      <>
        <button type="button" onClick={() => ahead(options)}>
          near
        </button>
        <button type="button" onClick={() => setOpen(!open)}>
          open
        </button>
        <button
          type="button"
          onClick={() => void queries.invalidateQueries({ queryKey: ['probe'] })}
        >
          written
        </button>
        {open && <Answer />}
      </>
    )
  }
  await screen(<Probe />)
  const press = (name: string) => page.getByRole('button', { name }).click()
  await press('near')
  await expect.poll(() => read.mock.calls.length).toBe(1)
  await press('open')
  await expect.element(page.getByText('the answer')).toBeVisible()
  expect(read).toHaveBeenCalledTimes(1)
  await press('open')
  // a write in between takes it away, as it would any answer
  await press('written')
  await press('open')
  await expect.poll(() => read.mock.calls.length).toBe(2)
})

it('has what fills a slot by the time it is opened', async () => {
  const load = vi.fn<LoadSlotReference>(async ({ id }) => ({
    kind: 'found',
    component: () => <p>{id}</p>,
  }))
  const loading = vi.fn(() => <p>on its way</p>)
  function Loading() {
    return loading()
  }
  function Probe() {
    useSlotsAhead(SLOT)
    const [open, setOpen] = useState(false)
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          open
        </button>
        {open && <UiSlot token={SLOT} loading={<Loading />} />}
      </>
    )
  }
  await screen(<Probe />, load)
  await expect.poll(() => load.mock.calls.map(([{ id }]) => id)).toEqual(['probe/one', 'probe/two'])
  await page.getByRole('button', { name: 'open' }).click()
  await expect.element(page.getByText('probe/two')).toBeVisible()
  expect(loading).not.toHaveBeenCalled()
  expect(load).toHaveBeenCalledTimes(2)
})
