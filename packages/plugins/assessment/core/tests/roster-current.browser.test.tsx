import { Effect, Queue, Stream } from 'effect'
import { afterEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { claimOf, DEFAULT_VIEWPORT } from './support/claims-pages.tsx'
import {
  memberOf,
  movedOf,
  openRoster,
  participantId,
  peopleOf,
  peoplePageOf,
  type RosterScene,
} from './support/roster-scene.tsx'
import { addressNow, apiError } from './support/screen.tsx'

// The people of a round while the round goes on: read again as things change,
// all of it however much there is, and asked for again where it did not come.

afterEach(() => page.viewport(DEFAULT_VIEWPORT.width, DEFAULT_VIEWPORT.height))

const people = () => page.getByTestId('claims-table').getByRole('row')
const sheet = () => page.getByTestId('person-sheet')

const open = async (at = '', scene: RosterScene = {}) => {
  await page.viewport(1440, 900)
  await openRoster({ ...scene, at })
  await expect.element(page.getByText('参评名单').first()).toBeVisible()
}

/** a round whose changes the test lets out, and how often each read was asked for */
const watched = () => {
  const line = Effect.runSync(Queue.unbounded<{ kind: string }>())
  const reads: Record<string, number> = {}
  const counted =
    <Input, Answer>(name: string, answer: (input: Input) => Answer) =>
    (input: Input) => {
      reads[name] = (reads[name] ?? 0) + 1
      return Effect.succeed(answer(input))
    }
  return {
    reads,
    wake: (...kinds: readonly string[]) => {
      for (const kind of kinds) Effect.runSync(Queue.offer(line, { kind }))
    },
    stubs: {
      watchBatch: () => Effect.succeed(Stream.fromQueue(line)),
      listRoster: counted('people', ({ query }: { query: Parameters<typeof peoplePageOf>[1] }) =>
        peoplePageOf(peopleOf(8), query),
      ),
      countBesideRoster: counted('beside', () => ({ moved: 0, removed: 0 })),
      getParticipant: counted('person', () => memberOf(peopleOf(8)[0]!)),
    },
  }
}

describe('while the round goes on', () => {
  it('reads the list, the counts and whoever is open once for all the changes of one burst', async () => {
    const { reads, wake, stubs } = watched()
    await open(`?participant=${participantId(1)}`, { stubs })
    await expect.element(sheet().getByTestId('statement')).toBeVisible()
    await expect.poll(() => reads['beside']).toBeGreaterThan(0)
    // the line opening is itself a word that something may have been missed
    await new Promise((resolve) => setTimeout(resolve, 1_300))
    const before = { ...reads }
    wake('entries-changed', 'review-instance-changed', 'result-changed', 'roster-changed')
    await expect.poll(() => reads['people'], { timeout: 4_000 }).toBe(before['people']! + 1)
    await expect.poll(() => reads['beside']).toBe(before['beside']! + 1)
    await expect.poll(() => reads['person']).toBe(before['person']! + 1)
    // and nobody is drawn as waiting in the meantime
    await expect.element(sheet().getByTestId('statement')).toBeVisible()
    await new Promise((resolve) => setTimeout(resolve, 1_300))
    expect(reads['people']).toBe(before['people']! + 1)
  })

  it('leaves what cannot have moved alone', async () => {
    const { reads, wake, stubs } = watched()
    await open('', { stubs })
    await expect.poll(() => people().elements().length).toBe(9)
    await new Promise((resolve) => setTimeout(resolve, 1_300))
    const before = reads['people']
    wake('publication-changed')
    await new Promise((resolve) => setTimeout(resolve, 1_300))
    expect(reads['people']).toBe(before)
  })
})

describe('somebody with more claims than one read holds', () => {
  it('is told in full', async () => {
    await open(`?participant=${participantId(1)}`, {
      claims: Array.from({ length: 230 }, (_, n) => claimOf(n + 1)),
    })
    await expect.element(sheet().getByTestId('statement')).toBeVisible()
    // the first of a question's claims, and all of the rest on a press
    await expect.poll(() => sheet().getByTestId('statement-claim').elements().length).toBe(20)
    await sheet().getByRole('button', { name: /210/ }).click()
    await expect.poll(() => sheet().getByTestId('statement-claim').elements().length).toBe(230)
  })
})

describe('what did not come', () => {
  it('is asked for again on a press, for somebody opened as for the list', async () => {
    let fails = true
    await open(`?participant=${participantId(1)}`, {
      stubs: {
        getParticipant: () =>
          fails
            ? Effect.fail(apiError('INTERNAL_ERROR'))
            : Effect.succeed(memberOf(peopleOf(8)[0]!)),
      },
    })
    const again = sheet().getByRole('button', { name: '重试' }).first()
    await expect.element(again).toBeVisible()
    fails = false
    await again.click()
    await expect.element(sheet().getByTestId('statement')).toBeVisible()
    expect(again.elements()).toHaveLength(0)
  })

  it('is asked for again for those the organization has elsewhere', async () => {
    let fails = true
    await open('?tab=moved', {
      moved: [movedOf(1)],
      stubs: {
        listParticipantPlacements: () =>
          fails
            ? Effect.fail(apiError('INTERNAL_ERROR'))
            : Effect.succeed({
                items: [movedOf(1)],
                total: 1,
                page: 1,
                pageSize: 50,
                kinds: [{ kind: 'unit', many: 1 }],
              }),
      },
    })
    const again = page.getByTestId('moved-body').getByRole('button', { name: '重试' })
    await expect.element(again).toBeVisible()
    fails = false
    await again.click()
    await expect
      .poll(() => page.getByRole('table', { name: '组织变更' }).getByRole('row').elements().length)
      .toBe(2)
  })
})

describe('a list that finds nobody', () => {
  it('says so, and lets everything go it is narrowed to', async () => {
    await open('?q=无此人')
    await expect.element(page.getByTestId('desk-empty')).toMatchTextContent('没有符合条件的参评人')
    await page.getByTestId('desk-empty').getByRole('button', { name: '清除筛选' }).click()
    await expect.poll(() => people().elements().length).toBe(9)
    expect(new URL(addressNow(), 'http://here').searchParams.get('q')).toBeNull()
  })
})
