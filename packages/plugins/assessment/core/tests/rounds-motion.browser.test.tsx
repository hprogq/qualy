import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { commands, page } from 'vitest/browser'
import { chooseView } from '../src/client/rounds/view.ts'
import { batch, frontOf, round, running, screen, stage, tableOf } from './support/batch-pages.tsx'

// How the page of rounds and the front page of a round come when they are gone
// to: their parts one after another, and the ring of the round from its place
// on the one to its place on the other. Neither keeps anybody waiting.

const ALL = '/assessment/batches'
const DAYS = 24

/** in a stage of ten days, of which seven are over */
const HERE = round({
  timeline: [stage('材料申报', 'current', -7 * DAYS), stage('审核', 'future', 3 * DAYS + 1)],
})
const OTHERS = ['b', 'c', 'd', 'e'].map((id) => round({ id, name: `批次 ${id}` }))
const stubs = {
  frontRounds: () => Effect.succeed(frontOf({ running: [HERE, ...OTHERS] })),
  listRounds: () => Effect.succeed(tableOf([HERE, ...OTHERS])),
  getTimeline: () => Effect.succeed({ timeline: running(3 * DAYS * 3600_000) }),
  // it runs: the front page of a draft has no ring of a stage
  getBatch: () => Effect.succeed({ batch: batch({ status: 'active' }) }),
}

const named = (thing: Element) =>
  thing.getAnimations().flatMap((one) => (one instanceof CSSAnimation ? [one.animationName] : []))
/** what moves something from one page to the next: not of the stylesheet */
const carries = (selector: string) => {
  const thing = document.querySelector(selector)
  return thing?.getAnimations().find((one) => !(one instanceof CSSAnimation))
}
const RING = '[data-testid="front-dial"] > div:last-child'
const DIAL = '[data-testid="time-side"] [data-testid="stage-dial"]'

beforeEach(async () => {
  await page.viewport(1512, 860)
  await commands.emulateMedia({ reducedMotion: 'no-preference' })
})
afterEach(async () => {
  chooseView('front')
  await commands.emulateMedia({ reducedMotion: 'reduce' })
  await page.viewport(1280, 800)
})

const there = async (testId: string) => {
  await expect.element(page.getByTestId(testId).first()).toBeInTheDocument()
}
const press = (selector: string) => document.querySelector<HTMLElement>(selector)!.click()
const ENTER = '[data-testid="enter-round"]'
/** out of the round, and where on the screen its dial was at that moment */
const allRounds = async () => {
  await page.getByTestId('round-name').click()
  const way = page.getByRole('link', { name: '全部测评' })
  await expect.element(way).toBeInTheDocument()
  const left = document.querySelector(DIAL)!.getBoundingClientRect()
  ;(way.element() as HTMLElement).click()
  return left
}

describe('the page of rounds, gone to', () => {
  it('has its parts come one after another, and is used from the first of them on', async () => {
    await screen(stubs, ALL)
    await there('enter-round')
    // what is known already comes whole, and not in the place of an outline
    press('[data-view="list"]')
    await there('round-row')
    press('[data-view="front"]')
    await there('enter-round')
    const key = document.querySelector<HTMLElement>(ENTER)!
    expect(named(key)).toEqual(['q-rise-in'])
    // the ring runs down to what is left: those of its pieces that have gone have a turn each
    const ring = document.querySelector(`${RING} svg`)!
    const gone = Number(ring.getAttribute('data-gone'))
    expect(gone).toBeGreaterThan(40)
    const turns = [...ring.children].map((piece) => piece.getAnimations()[0]?.effect?.getTiming())
    expect(turns.filter(Boolean)).toHaveLength(gone)
    expect(Number(turns[1]!.delay)).toBeGreaterThan(Number(turns[0]!.delay))
    // nobody waits for it to be over
    key.click()
    await expect.element(page.getByTestId('round-name')).toBeInTheDocument()
  })

  it('has the circles go out from the ring, and a press on the ground go out through them', async () => {
    await screen(stubs, ALL)
    await there('front-dial')
    const lines = [...document.querySelectorAll<SVGCircleElement>('[data-light-line]')]
    expect(lines).toHaveLength(8)
    await vi.waitFor(() => expect(lines[0]!.getAnimations()).toHaveLength(1))
    const waits = lines.map((line) => Number(line.getAnimations()[0]!.effect!.getTiming().delay))
    expect(waits).toEqual([...waits].sort((a, b) => a - b))
    const rest = () => lines.map((line) => line.getAnimations().length)
    for (const line of lines) for (const one of line.getAnimations()) one.finish()
    await vi.waitFor(() => expect(rest()).toEqual(lines.map(() => 0)))
    const pressOn = (selector: string) =>
      document
        .querySelector(selector)!
        .dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    // a key is pressed for what it does, which may be to open something over the page
    pressOn('[data-testid="new-round"] svg')
    expect(rest()).toEqual(lines.map(() => 0))
    pressOn('[data-slot="front-sheet"]')
    expect(rest()).toEqual(lines.map(() => 1))
  })

  // Each of them drawn as a picture of its own took more of the graphics memory
  // than there is, and a dialog that was opened over the page was not drawn.
  it('draws them in one, whatever moves among them', async () => {
    await screen(stubs, ALL)
    await there('front-dial')
    const all = document.querySelectorAll('[data-slot="ripples"], [data-slot="ripples"] *')
    expect(all.length).toBeGreaterThan(16)
    for (const one of all) {
      const { willChange, transform, maskImage, filter } = getComputedStyle(one)
      expect([willChange, transform, maskImage, filter]).toEqual(['auto', 'none', 'none', 'none'])
    }
  })

  it('is there at once for whoever asks for less motion', async () => {
    await commands.emulateMedia({ reducedMotion: 'reduce' })
    await screen(stubs, ALL)
    await expect.element(page.getByTestId('enter-round')).toBeVisible()
    const all = document.querySelector('[data-testid="rounds-desk"]')!
    expect(all.getAnimations({ subtree: true })).toEqual([])
    await page.getByTestId('enter-round').click()
    await expect.element(page.getByTestId('stage-dial').first()).toBeInTheDocument()
    expect(carries(DIAL)).toBeUndefined()
  })
})

describe('the ring of a round', () => {
  it('goes with its reader into the round, and comes back with them', async () => {
    await screen(stubs, ALL)
    await there('enter-round')
    // both pages have been here before, and each is put up whole with the press
    press(ENTER)
    await there('stage-dial')
    await allRounds()
    await there('enter-round')
    for (const one of document.getAnimations()) one.finish()
    const stood = document.querySelector(RING)!.getBoundingClientRect()
    press(ENTER)
    await vi.waitFor(() => expect(document.querySelector(DIAL)).not.toBeNull())
    const way = carries(DIAL)!
    way.pause()
    way.currentTime = 0
    const dial = () => document.querySelector(DIAL)!.getBoundingClientRect()
    const middle = ({ left, top, width, height }: DOMRect) => [left + width / 2, top + height / 2]
    for (const [at, length] of middle(stood).entries())
      expect(middle(dial())[at]).toBeCloseTo(length, 0)
    // the ring in it is as large as the one it was: it is drawn with room around it
    expect((dial().width * 220) / 252).toBeCloseTo(stood.width, 0)
    // it has run down already, and does not begin again on the way
    const pieces = document.querySelectorAll(`${DIAL} circle`)
    expect([...pieces].flatMap(named)).toEqual([])
    way.finish()

    // and out again
    for (const one of document.getAnimations()) one.finish()
    const left = await allRounds()
    await vi.waitFor(() => expect(document.querySelector(RING)).not.toBeNull())
    const back = carries(RING)!
    back.pause()
    back.currentTime = 0
    const ring = () => document.querySelector(RING)!.getBoundingClientRect()
    for (const [at, length] of middle(left).entries())
      expect(middle(ring())[at]).toBeCloseTo(length, 0)
    // it comes over the edge of the sheet and is not cut off by it, until it is there
    const sheet = document.querySelector('[data-slot="front-sheet"]')!
    expect(getComputedStyle(sheet).overflow).toBe('visible')
    back.finish()
    await expect.poll(() => getComputedStyle(sheet).overflow).toBe('hidden')
  })
})
