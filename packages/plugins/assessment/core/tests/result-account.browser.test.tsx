import { Effect } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { ResultLedger } from '../src/client/result/ResultLedger.tsx'
import {
  bandOf,
  batch,
  counted,
  entry,
  group,
  type Group,
  item,
  itemRow,
  normal,
  onPaper,
  PAGES,
  type Paper,
  PAPER,
  PARTICIPANT_ID,
  screen,
  scroller,
  sectionOf,
} from './support/result-pages.tsx'
import { addressNow, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The account of a result, line by line.

afterEach(() => page.viewport(414, 896))

/** a paper of `count` parts, one question each, each capped */
const many = (count: number): Paper => {
  const groups = Array.from({ length: count }, (_, index) =>
    group(`m${String(index)}`, `分组${String(index + 1)}`, { final: '1.00', cap: '5.00' }),
  )
  return onPaper<Paper>(
    {
      result: {
        mode: 'provisional',
        total: `${String(count)}.00`,
        groups,
        lines: groups.map((one) => counted(`${one.groupId}-e`, `${one.groupId}-q`, '1.00')),
      },
      items: groups.map((one) => item(`${one.groupId}-q`, one.groupId, `${one.name}记录`)),
      entries: groups.map((one) => entry(`${one.groupId}-e`, `${one.groupId}-q`, 'approved')),
    },
    null,
  )
}

/**
 * The paper the demo batches are set on (tools/demo/rules.ts): full marks
 * 100 over three parts, two of which hold groups of their own; a question
 * the paper holds itself, where one is asked for.
 */
const demo = (over: { own?: boolean; total?: string } = {}): Paper => {
  const total = over.total ?? '80.00'
  const groups: Group[] = [
    group('honour', '优秀学生教官与国旗班', { final: '3.00', cap: '3.00', parent: 'moral' }),
    group('practice', '社会实践与志愿服务', { final: '0.00', cap: '1.00', parent: 'moral' }),
    {
      ...group('moral', '品德行为表现', { final: '11.00', cap: '15.00', parent: PAPER }),
      itemsTotal: '8.00',
      childrenTotal: '3.00',
    },
    group('academic', '学业表现', { final: '60.00', cap: '75.00', parent: PAPER }),
    group('cadre', '学生干部', { final: '0.00', cap: '3.00', parent: 'sports' }),
    group('activity', '文体活动', { final: '4.00', raw: '6.00', cap: '4.00', parent: 'sports' }),
    {
      ...group('sports', '文体表现', { final: '9.00', cap: '10.00', parent: PAPER }),
      itemsTotal: '5.00',
      childrenTotal: '4.00',
    },
    {
      ...group(PAPER, '综合素质测评', { final: total, cap: '100.00' }),
      itemsTotal: over.own === true ? '30.00' : '0.00',
      childrenTotal: '80.00',
      raw: over.own === true ? '110.00' : '80.00',
    },
  ]
  const items = [
    item('moral-base', 'moral', '品德基础分', { channels: ['administrative'] }),
    item('honour-q', 'honour', '国旗班', { each: '3' }),
    item('practice-q', 'practice', '社会实践', { each: '1' }),
    item('academic-base', 'academic', '学业基础分', { channels: ['administrative'] }),
    item('sports-base', 'sports', '体育基础分', { channels: ['administrative'] }),
    item('cadre-q', 'cadre', '学生干部任职', { each: '1' }),
    item('activity-q', 'activity', '文体活动参与', { each: '2' }),
    ...(over.own === true ? [item('own-q', PAPER, '综合加分', { each: '30' })] : []),
  ]
  const entries = [
    entry('moral-a', 'moral-base', 'approved', { source: 'record' }),
    entry('honour-a', 'honour-q', 'approved'),
    entry('academic-a', 'academic-base', 'approved', { source: 'record' }),
    entry('sports-a', 'sports-base', 'approved', { source: 'record' }),
    ...['a', 'b', 'c'].map((key) => entry(`activity-${key}`, 'activity-q', 'approved')),
    ...(over.own === true ? [entry('own-a', 'own-q', 'approved')] : []),
  ]
  const lines = [
    counted('moral-a', 'moral-base', '8.00'),
    counted('honour-a', 'honour-q', '3.00'),
    counted('academic-a', 'academic-base', '60.00'),
    counted('sports-a', 'sports-base', '5.00'),
    ...['a', 'b', 'c'].map((key) => counted(`activity-${key}`, 'activity-q', '2.00')),
    ...(over.own === true ? [counted('own-a', 'own-q', '30.00')] : []),
  ]
  return { result: { mode: 'provisional', total, groups, lines }, items, entries }
}

describe('the rows of the account', () => {
  it('opens a question’s claims in place, and reads one in its drawer without leaving', async () => {
    await page.viewport(1440, 900)
    await screen(normal())
    await expect.element(page.getByTestId('result-total')).toBeVisible()
    const row = itemRow('q8')
    const toggle = row.querySelector('button[aria-expanded]') as HTMLElement
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    const fold = row.querySelector('[data-testid="ledger-lines"]') as HTMLElement
    // folded, its claims are out of reach
    expect(fold.hasAttribute('inert')).toBe(true)
    await userEvent.click(toggle)
    await expect.poll(() => toggle.getAttribute('aria-expanded')).toBe('true')
    await expect.poll(() => fold.getAttribute('data-open')).toBe('true')
    const lines = [...fold.querySelectorAll<HTMLElement>('[data-testid="ledger-line"]')]
    expect(lines.map((one) => one.getAttribute('data-entry'))).toEqual([
      'q8-a',
      'q8-b',
      'q8-c',
      'q8-d',
    ])
    // each says where it stands and what last happened to it, not only its figure
    expect(
      lines[1]!
        .querySelector('[data-testid="entry-standing"]')
        ?.getAttribute('data-entry-standing'),
    ).toBe('approved')
    expect(lines[1]!.getAttribute('data-act')).toBe('approved')
    // the claim names itself from what was filed
    expect(lines[1]!.textContent).toContain('调研b')
    await userEvent.click(lines[1]!)
    // the drawer opens over the account; the page stays where it is
    const drawer = page.getByRole('dialog')
    await expect.element(drawer).toBeVisible()
    await expect.element(drawer.getByText('调研b').first()).toBeVisible()
    expect(page.getByTestId('entries-page').elements()).toHaveLength(0)
    expect(addressNow()).toContain('/my-result')
    expect(addressNow()).toContain('detail=q8-b')
    // and closes back onto it
    await userEvent.keyboard('{Escape}')
    await expect.poll(() => addressNow().includes('detail=')).toBe(false)
    await expect.element(page.getByTestId('result-total')).toBeVisible()
  })

  it('puts the reader back on the claim they opened once its drawer closes', async () => {
    await page.viewport(1440, 900)
    await screen(normal())
    await expect.element(page.getByTestId('result-total')).toBeVisible()
    const row = itemRow('q8')
    await userEvent.click(row.querySelector('button[aria-expanded]') as HTMLElement)
    const claim = row.querySelector<HTMLElement>('[data-testid="ledger-line"][data-entry="q8-c"]')!
    claim.focus()
    await userEvent.keyboard('{Enter}')
    await expect.element(page.getByRole('dialog')).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.poll(() => addressNow().includes('detail=')).toBe(false)
    await expect
      .poll(() => (document.activeElement as HTMLElement | null)?.dataset['entry'])
      .toBe('q8-c')
    // and again from a question's only claim, the second time the drawer opens
    const only = itemRow('q6').querySelector<HTMLElement>('[data-testid="ledger-line"]')!
    only.focus()
    await userEvent.keyboard('{Enter}')
    await expect.element(page.getByRole('dialog')).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect
      .poll(() => (document.activeElement as HTMLElement | null)?.dataset['entry'])
      .toBe('q6-a')
  })

  it('opens and folds a question from the keyboard', async () => {
    await page.viewport(1440, 900)
    await screen(normal())
    await expect.element(page.getByTestId('result-total')).toBeVisible()
    const row = itemRow('q8')
    const toggle = row.querySelector('button[aria-expanded]') as HTMLElement
    toggle.focus()
    await userEvent.keyboard('{Enter}')
    await expect.poll(() => toggle.getAttribute('aria-expanded')).toBe('true')
    // the claims are now in reach of the keyboard
    const first = row.querySelector<HTMLElement>('[data-testid="ledger-line"]')!
    await userEvent.tab()
    expect(document.activeElement).toBe(first)
    toggle.focus()
    await userEvent.keyboard('{Enter}')
    await expect.poll(() => toggle.getAttribute('aria-expanded')).toBe('false')
  })

  it('lists the first six claims and shows the rest in place', async () => {
    await page.viewport(1440, 900)
    await screen(normal())
    await expect.element(page.getByTestId('result-total')).toBeVisible()
    const row = itemRow('q7')
    await userEvent.click(row.querySelector('button[aria-expanded]') as HTMLElement)
    const fold = row.querySelector('[data-testid="ledger-lines"]') as HTMLElement
    await expect.poll(() => fold.getAttribute('data-open')).toBe('true')
    const listed = () => [...fold.querySelectorAll<HTMLElement>('[data-testid="ledger-line"]')]
    expect(listed()).toHaveLength(6)
    // seventy-eight on the account and four still on their way
    const more = fold.querySelector('[data-testid="ledger-more"]') as HTMLElement
    expect(more.getAttribute('data-follow')).toBe('expand')
    expect(more.getAttribute('data-count')).toBe('76')
    // nothing in the fold leads away
    expect(
      fold.querySelector('[data-follow="all"], [data-follow="todo"], [data-follow="rest"]'),
    ).toBeNull()
    await userEvent.click(more)
    await expect.poll(() => listed().length).toBe(82)
    expect(fold.querySelector('[data-testid="ledger-more"]')).toBeNull()
    // the reader's place is the first claim that was not listed before
    await expect.poll(() => document.activeElement).toBe(listed()[6])
    expect(page.getByTestId('entries-page').elements()).toHaveLength(0)
  })

  it('moves the reader to the first claim shown on, whatever rows before it are', async () => {
    await page.viewport(1440, 900)
    const paper = normal()
    // a line of the account this reader cannot open, among the first six:
    // nothing names the claim behind it
    const unopened = {
      lineId: 'entry:unopened',
      kind: 'entry' as const,
      label: '志愿服务时长',
      value: '0.00',
      itemId: 'q7',
      provenance: {} as { entryId: string },
    }
    const lines = paper.result.lines
    const at = lines.findIndex((one) => one.itemId === 'q7')
    await screen({
      ...paper,
      result: { ...paper.result, lines: [...lines.slice(0, at), unopened, ...lines.slice(at)] },
    })
    await expect.element(page.getByTestId('result-total')).toBeVisible()
    const row = itemRow('q7')
    await userEvent.click(row.querySelector('button[aria-expanded]') as HTMLElement)
    const fold = row.querySelector('[data-testid="ledger-lines"]') as HTMLElement
    await expect.poll(() => fold.getAttribute('data-open')).toBe('true')
    // four still on their way, the one that cannot be opened, then the first
    // on the account; the seventh claim is the second one approved
    expect(fold.querySelector('[data-line="entry:unopened"]')?.tagName).toBe('DIV')
    await userEvent.click(fold.querySelector('[data-testid="ledger-more"]') as HTMLElement)
    await expect
      .poll(() => (document.activeElement as HTMLElement | null)?.dataset['line'])
      .toBe('entry:vol-1')
  })

  it('lists what waits on the reader first, and opens it in place', async () => {
    await page.viewport(1440, 900)
    await screen(normal())
    await expect.element(page.getByTestId('result-total')).toBeVisible()
    // three approved, four under review, and one sent back for revision
    const row = itemRow('q3')
    expect(row.querySelector('[data-tag]')?.getAttribute('data-tag')).toBe('todo')
    await userEvent.click(row.querySelector('button[aria-expanded]') as HTMLElement)
    const fold = row.querySelector('[data-testid="ledger-lines"]') as HTMLElement
    await expect.poll(() => fold.getAttribute('data-open')).toBe('true')
    const lines = [...fold.querySelectorAll<HTMLElement>('[data-testid="ledger-line"]')]
    // the one sent back, then the four under review, then the account's own
    expect(lines.map((one) => one.getAttribute('data-entry'))).toEqual([
      'q3-h',
      'q3-d',
      'q3-e',
      'q3-f',
      'q3-g',
      'q3-a',
    ])
    expect(lines[0]!.getAttribute('data-standing')).toBe('open')
    expect(lines[0]!.getAttribute('data-act')).toBe('returned')
    expect(lines[5]!.getAttribute('data-standing')).toBe('approved')
    expect(fold.querySelector('[data-follow="todo"]')).toBeNull()
    await userEvent.click(lines[0]!)
    await expect.element(page.getByRole('dialog')).toBeVisible()
    expect(addressNow()).toContain('detail=q3-h')
    expect(page.getByTestId('entries-page').elements()).toHaveLength(0)
  })

  it('opens a question with nothing on the account yet to the claims under review', async () => {
    await page.viewport(1440, 900)
    await screen(normal())
    await expect.element(page.getByTestId('result-total')).toBeVisible()
    // two under review and nothing decided: the row opens to them
    const row = itemRow('q4')
    expect(row.querySelector('[data-testid="ledger-lead"]')).toBeNull()
    await userEvent.click(row.querySelector('button[aria-expanded]') as HTMLElement)
    const lines = [...row.querySelectorAll<HTMLElement>('[data-testid="ledger-line"]')]
    expect(lines.map((one) => [one.getAttribute('data-entry'), one.dataset['standing']])).toEqual([
      ['q4-a', 'open'],
      ['q4-b', 'open'],
    ])
    // not on the account, so what it would come to is said apart from the figure
    expect(row.getAttribute('data-value')).toBe('0.00')
    expect(lines[0]!.querySelector('[data-would]')?.getAttribute('data-would')).toBe('8.00')
    expect(page.getByTestId('entries-page').elements()).toHaveLength(0)
  })

  it('says under a question what its figure waits for, not the count its mark already gives', async () => {
    await page.viewport(1440, 900)
    await screen(normal())
    await expect.element(page.getByTestId('result-total')).toBeVisible()
    const made = (itemId: string) =>
      itemRow(itemId).querySelector('[data-made]')?.getAttribute('data-made') ?? null
    const rule = (itemId: string) =>
      itemRow(itemId).querySelector('[data-rule]')?.getAttribute('data-rule') ?? null
    // only under review, and only a draft: the reason the figure is nothing
    expect(made('q4')).toBe('waits')
    expect(made('q9')).toBe('waits')
    // decided claims beside the ones the mark counts
    expect(made('q3')).toBe('claims')
    // one record by the office says so once, on its own line
    expect(made('q6')).toBe('claim')
    expect(rule('q6')).toBeNull()
    expect(rule('q3')).toBe('each')
  })

  it('opens a question’s only claim straight from its row, without leaving', async () => {
    await page.viewport(1440, 900)
    await screen(normal())
    await expect.element(page.getByTestId('result-total')).toBeVisible()
    // one record by the office: a fold would only say the row again
    const row = itemRow('q6')
    expect(row.getAttribute('data-value')).toBe('9.50')
    expect(row.querySelector('[aria-expanded]')).toBeNull()
    expect(row.querySelector('[data-testid="ledger-lines"]')).toBeNull()
    const claim = row.querySelector('[data-testid="ledger-line"]') as HTMLElement
    expect(claim.getAttribute('data-entry')).toBe('q6-a')
    await userEvent.click(claim)
    await expect.element(page.getByRole('dialog')).toBeVisible()
    expect(addressNow()).toContain('detail=q6-a')
    expect(page.getByTestId('entries-page').elements()).toHaveLength(0)
    // one still on its way, alone on its question, opens the same way
    await userEvent.keyboard('{Escape}')
    await expect.poll(() => addressNow().includes('detail=')).toBe(false)
    const draft = itemRow('q9').querySelector('[data-testid="ledger-line"]') as HTMLElement
    expect(draft.getAttribute('data-entry')).toBe('q9-a')
    await userEvent.click(draft)
    await expect.poll(() => addressNow()).toContain('detail=q9-a')
  })

  it('writes no middle dot anywhere on the page', async () => {
    // the owner's rule for this page's copy: parts are set apart by space,
    // a rule or a line of their own
    await page.viewport(1440, 900)
    await screen(normal())
    await expect.element(page.getByTestId('result-total')).toBeVisible()
    for (const toggle of document.querySelectorAll<HTMLElement>(
      '[data-testid="ledger-item"] > button[aria-expanded]',
    )) {
      await userEvent.click(toggle)
    }
    expect(document.body.textContent).not.toContain('·')
  })

  it('sets a claim’s own words apart from what became of it with a rule, not a wide space', async () => {
    await page.viewport(1440, 900)
    await screen(normal())
    await expect.element(page.getByTestId('result-total')).toBeVisible()
    // one record by the office: when and what, then what it says of itself
    const made = itemRow('q6').querySelector<HTMLElement>('[data-made="claim"]')!
    const rule = made.querySelector<HTMLElement>('[aria-hidden]')!
    const said = [...made.childNodes].find((node) =>
      node.textContent?.includes('课程加权平均分 95.02'),
    )!
    expect(said.nodeType).toBe(Node.TEXT_NODE)
    const identity = document.createRange()
    identity.selectNodeContents(said)
    expect(rule.getBoundingClientRect().width).toBeGreaterThan(0)
    expect(identity.getBoundingClientRect().left).toBeGreaterThan(
      rule.getBoundingClientRect().right,
    )
    // no character does the work of the rule anywhere on the page
    expect(document.body.textContent).not.toContain('\u3000')
  })

  it('keeps a record the office revoked on the account apart from a plain zero', async () => {
    await page.viewport(1440, 900)
    await screen(normal())
    await expect.element(page.getByTestId('result-total')).toBeVisible()
    const revoked = itemRow('q16')
    expect(revoked.getAttribute('data-value')).toBe('0.00')
    const line = revoked.querySelector('[data-line-kind]') as HTMLElement
    expect(line.getAttribute('data-line-kind')).toBe('excluded-evidence')
    expect(line.getAttribute('data-revoked')).toBe('true')
    // nothing filed is a zero with no line behind it
    const silent = itemRow('q2')
    expect(silent.getAttribute('data-value')).toBe('0.00')
    expect(silent.querySelector('[data-line-kind]')).toBeNull()
    // a withdrawn question stays, marked as withdrawn, and shows no figure
    // rather than a zero it was never scored to
    expect(itemRow('q13').getAttribute('data-voided')).toBe('true')
    expect(itemRow('q13').querySelector('[data-testid="ledger-value"]')?.textContent).toBe('—')
    expect(itemRow('q2').querySelector('[data-testid="ledger-value"]')?.textContent).toBe('0.00')
  })

  it('opens nothing under a withdrawn question, whatever its claims had come to', async () => {
    await page.viewport(1440, 900)
    const paper = normal()
    // decided before the question was withdrawn: they keep their decisions,
    // and the account holds the one line for the question instead
    await screen({
      ...paper,
      entries: [
        ...paper.entries,
        entry('q13-a', 'q13', 'approved'),
        entry('q13-b', 'q13', 'rejected'),
      ],
    })
    await expect.element(page.getByTestId('result-total')).toBeVisible()
    const row = itemRow('q13')
    expect(row.getAttribute('data-voided')).toBe('true')
    expect(row.querySelector('[aria-expanded]')).toBeNull()
    expect(row.querySelector('[data-testid="ledger-lines"]')).toBeNull()
    expect(row.querySelector('button')).toBeNull()
    expect(row.querySelector('[data-made]')?.getAttribute('data-made')).toBe('voided')
    expect(row.querySelector('[data-testid="ledger-value"]')?.textContent).toBe('—')
  })

  it('tells a claim its owner gave up from one that was refused', async () => {
    await page.viewport(1440, 900)
    await screen(normal())
    await expect.element(page.getByTestId('result-total')).toBeVisible()
    const row = itemRow('q10')
    expect(row.getAttribute('data-value')).toBe('0.00')
    await userEvent.click(row.querySelector('button[aria-expanded]') as HTMLElement)
    const lines = [...row.querySelectorAll<HTMLElement>('[data-testid="ledger-line"]')]
    expect(lines.map((one) => [one.getAttribute('data-entry'), one.dataset['standing']])).toEqual([
      ['q10-a', 'refused'],
      ['q10-b', 'abandoned'],
    ])
  })

  // the English words for a claim's state run long: "Additional material
  // required" is three times "In review"
  it.each([1920, 1280, 834, 390, 360])(
    'keeps where each claim stands clear of its figure, however long the word for it (%i wide)',
    async (width) => {
      await page.viewport(width, 900)
      await screen(normal(), {}, 'en-US')
      await expect.element(page.getByTestId('result-total')).toBeVisible()
      for (const itemId of ['q3', 'q7', 'q10']) {
        const toggle = itemRow(itemId).querySelector<HTMLElement>('button[aria-expanded]')!
        if (toggle.getAttribute('aria-expanded') !== 'true') await userEvent.click(toggle)
      }
      const lines = [...document.querySelectorAll<HTMLElement>('[data-testid="ledger-line"]')]
      const standing = lines.filter((one) =>
        one.querySelector('[data-testid="ledger-line-standing"]'),
      )
      // the long ones are there to be kept clear of
      expect(
        standing.some((one) => one.querySelector('[data-entry-standing="needs_revision"]')),
      ).toBe(true)
      for (const line of standing) {
        const figure = line
          .querySelector<HTMLElement>('[data-testid="ledger-line-figure"]')!
          .getBoundingClientRect()
        const seat = line.querySelector<HTMLElement>('[data-testid="ledger-line-standing"]')!
        const chip = seat.firstElementChild as HTMLElement
        const drawn = chip.getBoundingClientRect()
        // the chip is drawn whole, inside its own place, and short of the figure
        expect(drawn.right, `${String(width)} ${line.dataset['entry']}`).toBeLessThanOrEqual(
          figure.left,
        )
        expect(drawn.right).toBeLessThanOrEqual(seat.getBoundingClientRect().right + 0.5)
        if (width >= 390) expect(chip.scrollWidth).toBeLessThanOrEqual(seat.clientWidth + 0.5)
        // and nothing else on the line runs into the figure either
        for (const part of line.querySelectorAll<HTMLElement>('span')) {
          if (part.closest('[data-testid="ledger-line-figure"]') !== null) continue
          const box = part.getBoundingClientRect()
          if (box.width === 0) continue
          expect(box.right, `${String(width)} ${line.dataset['entry']}`).toBeLessThanOrEqual(
            figure.left + 0.5,
          )
        }
      }
      // every chip in a question's claims starts at the same place at a desk
      if (width >= 834) {
        const fold = itemRow('q3').querySelector<HTMLElement>('[data-testid="ledger-lines"]')!
        const starts = new Set(
          [...fold.querySelectorAll<HTMLElement>('[data-testid="ledger-line-standing"]')].map(
            (one) => Math.round(one.getBoundingClientRect().left),
          ),
        )
        expect(starts.size).toBe(1)
      }
    },
  )

  it('draws the account’s own word on a claim at the size of the chip beside it', async () => {
    await page.viewport(1440, 900)
    await screen(normal())
    await expect.element(page.getByTestId('result-total')).toBeVisible()
    for (const itemId of ['q3', 'q10']) {
      await userEvent.click(itemRow(itemId).querySelector('button[aria-expanded]') as HTMLElement)
    }
    // refused and given up: the account's words; under review: the claim's chip
    const tag = itemRow('q10').querySelector<HTMLElement>('[data-line-tag]')!
    const chip = itemRow('q3').querySelector<HTMLElement>('[data-testid="entry-standing"]')!
    expect(tag.getBoundingClientRect().height).toBe(chip.getBoundingClientRect().height)
    expect(getComputedStyle(tag).fontSize).toBe(getComputedStyle(chip).fontSize)
  })

  it('says a draft counts once it is submitted and approved, not only approved', async () => {
    await page.viewport(1440, 900)
    const paper = normal()
    // a draft beside a refused claim and one given up
    await screen({ ...paper, entries: [...paper.entries, entry('q10-c', 'q10', 'draft')] })
    await expect.element(page.getByTestId('result-total')).toBeVisible()
    for (const itemId of ['q3', 'q10']) {
      await userEvent.click(itemRow(itemId).querySelector('button[aria-expanded]') as HTMLElement)
    }
    const once = (entryId: string) =>
      document
        .querySelector(`[data-entry="${entryId}"] [data-testid="ledger-line-figure"]`)
        ?.getAttribute('data-counts-once') ?? null
    expect(once('q10-c')).toBe('submitted')
    expect(once('q3-d')).toBe('approved')
    // what is on the account already says no more than its figure
    expect(once('q3-a')).toBeNull()
  })

  it('marks what waits on the reader, what is unsent, and what is only under review', async () => {
    await page.viewport(1440, 900)
    await screen(normal())
    await expect.element(page.getByTestId('result-total')).toBeVisible()
    const tag = (itemId: string) =>
      itemRow(itemId).querySelector('[data-tag]')?.getAttribute('data-tag') ?? null
    expect(tag('q3')).toBe('todo')
    expect(tag('q7')).toBe('todo')
    expect(tag('q9')).toBe('drafts')
    expect(tag('q4')).toBe('pending')
    expect(tag('q8')).toBeNull()
  })
})

describe('the way to file another claim', () => {
  const open = { state: 'available' as const, reason: null }
  const full = { state: 'blocked' as const, reason: 'max-entries' }
  const read = async (status = 'active') => {
    await page.viewport(1440, 900)
    const paper = normal()
    await screen(paper, {
      getBatch: () => Effect.succeed({ batch: { ...batch, status } }),
      listMyEntries: () =>
        Effect.succeed({
          participantId: PARTICIPANT_ID,
          entries: paper.entries,
          nextCursor: null,
          attention: { unreadEntryIds: [] },
          filing: paper.items.map((one) => ({
            itemId: one.id,
            create: one.id === 'q8' ? full : open,
            submit: open,
          })),
        }),
    })
    await expect.element(page.getByTestId('result-total')).toBeVisible()
  }
  const addOf = (itemId: string) =>
    itemRow(itemId).querySelector<HTMLElement>('[data-follow="add"]')

  it('offers it at the foot of a question’s claims, and goes to My entries at that question', async () => {
    await read()
    await userEvent.click(itemRow('q3').querySelector('button[aria-expanded]') as HTMLElement)
    // a question already full offers no way to add to it
    expect(addOf('q8')).toBeNull()
    // nor does one the office records, whatever the stage allows: its one
    // record still opens straight from the row
    expect(itemRow('q14').querySelector('[aria-expanded]')).toBeNull()
    expect(addOf('q14')).toBeNull()
    await userEvent.click(addOf('q3')!)
    await expect.element(page.getByTestId('entries-page')).toBeInTheDocument()
    expect(addressNow()).toContain('open=q3')
  })

  it('opens a question with one claim to hold the way on, rather than opening the claim', async () => {
    await read()
    const toggle = itemRow('q9').querySelector<HTMLElement>('button[aria-expanded]')!
    await userEvent.click(toggle)
    const fold = itemRow('q9').querySelector<HTMLElement>('[data-testid="ledger-lines"]')!
    await expect.poll(() => fold.getAttribute('data-open')).toBe('true')
    expect(fold.querySelector('[data-entry="q9-a"]')).not.toBeNull()
    expect(addOf('q9')).not.toBeNull()
  })

  it('offers none on an account that has stopped moving', async () => {
    await read('archived')
    for (const toggle of document.querySelectorAll<HTMLElement>(
      '[data-testid="ledger-item"] > button[aria-expanded]',
    )) {
      await userEvent.click(toggle)
    }
    expect(document.querySelector('[data-follow="add"]')).toBeNull()
  })
})

describe('a question the stages keep shut', () => {
  const stage = (status: 'ended' | 'current' | 'future', index: number) => ({
    phaseId: `stage-${String(index)}`,
    displayName: `阶段${String(index)}`,
    entryNote: '',
    status,
    description: '',
    entry: { kind: 'pending' as const, at: null },
  })
  const madeOf = (itemId: string) =>
    itemRow(itemId).querySelector('[data-made]')?.getAttribute('data-made') ?? null

  /** the paper, with filing into q2 refused for `reason`, or open, and every other question open */
  const read = async (
    stages: ReturnType<typeof stage>[],
    reason: string | null,
    batchStatus = 'active',
  ) => {
    await page.viewport(1440, 900)
    const paper = normal()
    const open = { state: 'available' as const, reason: null }
    await screen(paper, {
      getBatch: () => Effect.succeed({ batch: { ...batch, status: batchStatus } }),
      getTimeline: () => Effect.succeed({ timeline: stages }),
      listMyEntries: () =>
        Effect.succeed({
          participantId: PARTICIPANT_ID,
          entries: paper.entries,
          nextCursor: null,
          attention: { unreadEntryIds: [] },
          filing: paper.items.map((one) => ({
            itemId: one.id,
            create:
              one.id === 'q2' && reason !== null ? { state: 'blocked' as const, reason } : open,
            submit: open,
          })),
        }),
    })
    await expect.element(page.getByTestId('result-total')).toBeVisible()
  }

  it('says filing has not opened where no stage has begun', async () => {
    await read([stage('future', 1), stage('future', 2)], 'no-active-phase')
    await expect.poll(() => madeOf('q2')).toBe('unopened')
  })

  it('says nothing was filed where filing is open', async () => {
    await read([stage('current', 1), stage('future', 2)], null)
    expect(madeOf('q2')).toBe('none')
  })

  it('says filing has closed where no stage lies ahead', async () => {
    await read([stage('ended', 1), stage('current', 2)], 'phase-closed')
    await expect.poll(() => madeOf('q2')).toBe('ended')
  })

  it('says only that filing is not open now where stages lie both behind and ahead', async () => {
    await read([stage('ended', 1), stage('current', 2), stage('future', 3)], 'item-out-of-scope')
    await expect.poll(() => madeOf('q2')).toBe('shut')
  })

  it('says only what was filed on an archived account', async () => {
    await read([stage('ended', 1)], 'no-active-phase', 'archived')
    await expect
      .element(page.getByTestId('result-moving'))
      .toHaveAttribute('data-closed', 'archived')
    expect(madeOf('q2')).toBe('none')
  })
})

describe('the paper a batch is set on', () => {
  it('moves between the parts of the paper at a desk, with the bar dividing its full marks', async () => {
    await page.viewport(1440, 900)
    await screen(demo())
    await expect.element(page.getByTestId('result-total')).toHaveTextContent('80.00')
    await expect
      .element(page.getByTestId('result-ledger'))
      .toHaveAttribute('data-layout', 'outline')
    // the paper itself is no band: its parts are what the reader moves between
    await expect.poll(() => page.getByTestId('outline-group').elements().length).toBe(3)
    expect(
      page
        .getByTestId('outline-group')
        .elements()
        .map((one) => one.getAttribute('data-group')),
    ).toEqual(['moral', 'academic', 'sports'])
    expect(document.querySelector(`[data-testid="ledger-group"][data-group="${PAPER}"]`)).toBeNull()
    await expect.element(page.getByTestId('result-out-of')).toHaveAttribute('data-full', '100.00')
    await expect.element(page.getByTestId('result-shares')).toHaveAttribute('data-count', '3')
    // the groups inside the parts are lighter headings under their band
    expect(
      [...sectionOf('moral').querySelectorAll('[data-testid="ledger-subgroup"]')].map((one) =>
        one.getAttribute('data-group'),
      ),
    ).toEqual(['honour', 'practice'])
  })

  it('folds the parts of the paper into chips on a phone', async () => {
    await page.viewport(390, 844)
    await screen(demo())
    await expect.element(page.getByTestId('result-total')).toBeVisible()
    await expect.element(page.getByTestId('result-ledger')).toHaveAttribute('data-layout', 'strip')
    expect(
      page
        .getByTestId('strip-group')
        .elements()
        .map((one) => one.getAttribute('data-group')),
    ).toEqual(['moral', 'academic', 'sports'])
    expect(scroller().scrollWidth).toBeLessThanOrEqual(scroller().clientWidth + 1)
  })

  it('stands the paper’s own questions first with no band, and its limit last', async () => {
    await page.viewport(1440, 900)
    await screen(demo({ own: true, total: '100.00' }))
    await expect.element(page.getByTestId('result-total')).toHaveTextContent('100.00')
    const card = sectionOf('moral').parentElement!
    const first = card.firstElementChild as HTMLElement
    expect(first.getAttribute('data-kind')).toBe('paper')
    expect(first.querySelector('h2')).toBeNull()
    expect(itemRow('own-q').getAttribute('data-value')).toBe('30.00')
    // the paper's full mark held the round back: one line, after every part
    const limits = page.getByTestId('group-adjustment').elements()
    const last = limits.at(-1)!
    expect([last.getAttribute('data-rule'), last.getAttribute('data-delta')]).toEqual([
      'cap',
      '-10.00',
    ])
    expect(last.parentElement).toBe(card)
    expect(
      sectionOf('sports').compareDocumentPosition(last) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    // a question of the paper's own that adds is a part no bar of the parts shows
    expect(page.getByTestId('result-shares').elements()).toHaveLength(0)
  })
})

describe('rounds of other shapes', () => {
  it('draws one group with no outline, no chips and no bar', async () => {
    await page.viewport(1440, 900)
    await screen(many(1))
    await expect.element(page.getByTestId('result-total')).toHaveTextContent('1.00')
    await expect.element(page.getByTestId('result-ledger')).toHaveAttribute('data-layout', 'single')
    expect(page.getByTestId('result-shares').elements()).toHaveLength(0)
  })

  it('prints no full mark beside a group that adds with no limit, even before it has scored', async () => {
    await page.viewport(1440, 900)
    // full marks not set on the paper, so its parts would have to say them
    await screen(
      onPaper<Paper>(
        {
          result: {
            mode: 'provisional',
            total: '5.00',
            groups: [
              group('capped', '学业', { final: '5.00', cap: '10.00' }),
              group('open', '附加分', { final: '0.00' }),
            ],
            lines: [counted('capped-e', 'capped-q', '5.00')],
          },
          items: [
            item('capped-q', 'capped', '课程成绩'),
            item('open-q', 'open', '附加项目', { each: '3' }),
          ],
          entries: [entry('capped-e', 'capped-q', 'approved')],
        },
        null,
      ),
    )
    await expect.element(page.getByTestId('result-total')).toHaveTextContent('5.00')
    expect(page.getByTestId('result-out-of').elements()).toHaveLength(0)
    expect(page.getByTestId('result-shares').elements()).toHaveLength(0)
  })

  it('lets dozens of groups scroll in the outline, with no bar to read', async () => {
    await page.viewport(1440, 900)
    await screen(many(24))
    await expect.poll(() => page.getByTestId('outline-group').elements().length).toBe(24)
    const outline = page.getByTestId('result-outline').element() as HTMLElement
    expect(outline.scrollHeight).toBeGreaterThan(outline.clientHeight)
    expect(page.getByTestId('result-shares').elements()).toHaveLength(0)
  })

  it('stands questions no group holds as rows of their own', async () => {
    await page.viewport(1440, 900)
    await screen({
      result: {
        mode: 'provisional',
        total: '3.00',
        groups: [],
        lines: [counted('flat-e', 'flat-q', '3.00')],
      },
      items: [
        item('flat-q', 'nowhere', '志愿培训完成'),
        item('flat-r', 'nowhere', '优秀志愿者称号'),
      ],
      entries: [entry('flat-e', 'flat-q', 'approved')],
    })
    await expect.element(page.getByTestId('result-total')).toHaveTextContent('3.00')
    await expect.element(page.getByTestId('result-ledger')).toHaveAttribute('data-layout', 'single')
    // no band over them: there is nothing to group them under
    expect(sectionOf('ungrouped').querySelector('h2')).toBeNull()
    expect(itemRow('flat-q').getAttribute('data-value')).toBe('3.00')
    expect(itemRow('flat-r').getAttribute('data-value')).toBe('0.00')
  })

  it('offers the filing page when the round asks nothing yet', async () => {
    await page.viewport(1440, 900)
    await screen({
      result: { mode: 'provisional', total: '0.00', groups: [], lines: [] },
      items: [],
      entries: [],
    })
    await expect.element(page.getByTestId('result-empty')).toBeVisible()
    await page.getByTestId('result-empty').getByRole('button').click()
    await expect.element(page.getByTestId('entries-page')).toBeInTheDocument()
  })
})

describe('the ledger inside another page', () => {
  it('stands its bands under whatever that page already pins', async () => {
    await page.viewport(1440, 900)
    const paper = normal()
    await renderScreen({
      client: fakeClient({
        app: { getManifest: () => Effect.succeed({ ...emptyManifest(), pages: PAGES }) },
      }),
      children: (
        <div data-testid="scroller" style={{ height: '100dvh', overflowY: 'auto' }}>
          <div
            data-testid="pinned"
            style={{ position: 'sticky', top: 0, zIndex: 10, height: 48, background: 'white' }}
          />
          <ResultLedger
            result={paper.result}
            items={paper.items}
            entries={paper.entries}
            reader="staff"
            stickyTop={48}
            onEntryOpen={() => {}}
          />
        </div>
      ),
    })
    await expect.element(page.getByTestId('result-total')).toBeVisible()
    await page
      .getByRole('button', { name: /学业与科研/ })
      .first()
      .click()
    await expect
      .poll(() =>
        Math.abs(
          bandOf('g2').getBoundingClientRect().top -
            page.getByTestId('pinned').element().getBoundingClientRect().bottom,
        ),
      )
      .toBeLessThan(2)
  })

  it('lines up at the start of a page that lines its own content up there', async () => {
    await page.viewport(1440, 900)
    const paper = many(1)
    await renderScreen({
      client: fakeClient({
        app: { getManifest: () => Effect.succeed({ ...emptyManifest(), pages: PAGES }) },
      }),
      children: (
        <ResultLedger
          result={paper.result}
          items={paper.items}
          entries={paper.entries}
          reader="staff"
          align="start"
        />
      ),
    })
    await expect.element(page.getByTestId('result-total')).toBeVisible()
    const seat = page.getByTestId('result-ledger').element().getBoundingClientRect()
    const total = page.getByTestId('result-total').element().getBoundingClientRect()
    const band = sectionOf('m0').getBoundingClientRect()
    expect(Math.abs(total.left - seat.left)).toBeLessThan(4)
    expect(Math.abs(band.left - seat.left)).toBeLessThan(2)
  })

  it('asks every page that shows it to say who is reading', () => {
    const paper = normal()
    const unsaid = (
      // @ts-expect-error a page must say whose account it shows
      <ResultLedger result={paper.result} items={paper.items} entries={paper.entries} />
    )
    expect(unsaid.props).not.toHaveProperty('reader')
  })

  it('does not speak to a staff reader as the one who must act', async () => {
    await page.viewport(1440, 900)
    const paper = normal()
    const ledger = (reader: 'owner' | 'staff') => (
      <div data-testid={`as-${reader}`}>
        <ResultLedger
          result={paper.result}
          items={paper.items}
          entries={paper.entries}
          reader={reader}
          onItemOpen={() => {}}
        />
      </div>
    )
    await renderScreen({
      client: fakeClient({
        app: { getManifest: () => Effect.succeed({ ...emptyManifest(), pages: PAGES }) },
      }),
      children: (
        <>
          {ledger('owner')}
          {ledger('staff')}
        </>
      ),
    })
    await expect.element(page.getByTestId('as-staff').getByTestId('result-total')).toBeVisible()
    const said = (reader: 'owner' | 'staff', selector: string) =>
      page.getByTestId(`as-${reader}`).element().querySelector(selector)?.textContent ?? null
    // the same marks and the same ways on, in another voice
    for (const selector of [
      '[data-item="q3"] [data-tag="todo"]',
      '[data-item="q3"] [data-follow="todo"]',
      '[data-item="q7"] [data-follow="all"]',
    ]) {
      expect(said('staff', selector)).not.toBeNull()
      expect(said('staff', selector)).not.toBe(said('owner', selector))
    }
  })

  it('leads a staff reader to the claims off the account through the page’s own ways', async () => {
    await page.viewport(1440, 900)
    const eight = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((key) => `many-${key}`)
    const onEntryOpen = vi.fn()
    const onItemOpen = vi.fn()
    await renderScreen({
      client: fakeClient({
        app: { getManifest: () => Effect.succeed({ ...emptyManifest(), pages: PAGES }) },
      }),
      children: (
        <ResultLedger
          result={{
            mode: 'provisional',
            total: '11.00',
            groups: [group('g', '综合', { final: '11.00' })],
            lines: [
              counted('one-a', 'one', '3.00'),
              ...eight.map((id) => counted(id, 'many', '1.00')),
            ],
          }}
          items={[
            item('one', 'g', '社会实践', { each: '3' }),
            item('back', 'g', '学术竞赛获奖', { each: '6' }),
            item('many', 'g', '志愿服务时长', { each: '1' }),
          ]}
          entries={[
            entry('one-a', 'one', 'approved'),
            entry('one-b', 'one', 'in_review'),
            entry('back-a', 'back', 'needs_revision'),
            ...eight.map((id) => entry(id, 'many', 'approved')),
            entry('many-x', 'many', 'needs_revision'),
            entry('many-y', 'many', 'in_review', { supplement: true }),
          ]}
          reader="staff"
          onEntryOpen={onEntryOpen}
          onItemOpen={onItemOpen}
        />
      ),
    })
    await expect.element(page.getByTestId('result-total')).toBeVisible()
    const open = async (itemId: string) => {
      await userEvent.click(itemRow(itemId).querySelector('button[aria-expanded]') as HTMLElement)
      const fold = itemRow(itemId).querySelector('[data-testid="ledger-lines"]') as HTMLElement
      await expect.poll(() => fold.getAttribute('data-open')).toBe('true')
      return fold
    }

    // one decided claim and one still under review: the claim opens in
    // place, and the rest of the question is one press on
    const one = await open('one')
    expect(one.querySelectorAll('[data-testid="ledger-line"]')).toHaveLength(1)
    await userEvent.click(one.querySelector('[data-follow="rest"]') as HTMLElement)
    expect(onItemOpen).toHaveBeenLastCalledWith('one')

    // nothing decided and one claim waiting on the participant: the row is it
    expect(itemRow('back').querySelector('[data-tag]')?.getAttribute('data-tag')).toBe('todo')
    await userEvent.click(
      itemRow('back').querySelector('[data-testid="ledger-lead"]') as HTMLElement,
    )
    expect(onEntryOpen).toHaveBeenLastCalledWith('back-a')

    // two waiting and more decided than the fold lists: both lead to the
    // question, which holds them all
    const many = await open('many')
    const waiting = many.querySelector('[data-follow="todo"]') as HTMLElement
    expect(waiting.getAttribute('data-count')).toBe('2')
    await userEvent.click(waiting)
    expect(onItemOpen).toHaveBeenLastCalledWith('many')
    const all = many.querySelector('[data-follow="all"]') as HTMLElement
    expect(all.getAttribute('data-count')).toBe('8')
    onItemOpen.mockClear()
    await userEvent.click(all)
    expect(onItemOpen).toHaveBeenCalledWith('many')
  })
})
