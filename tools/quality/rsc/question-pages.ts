import type { BrowserContext, Page } from 'playwright'

/** each page of a question, by its address and what is on it from the first */
const PAGES = [
  { name: 'read', search: '', whole: 'question-body' },
  { name: 'set up', search: '&panel=basics', whole: 'setup-page' },
  { name: 'set up by its fields', search: '&panel=fields', whole: 'setup-page' },
  { name: 'set up by its review', search: '&panel=review', whole: 'setup-page' },
  { name: 'set up by its basis', search: '&panel=basis', whole: 'setup-page' },
] as const

/** what a slow line takes for each file that is asked for only once the page is taken over */
const LATE_MS = 1_500

/**
 * The pages of one question, drawn by the server and taken over by the
 * application: everything on them that can be told by a name of its own is
 * there from the first, and stays where it is, whatever is still on its way.
 */
export async function acceptQuestionPages({
  context,
  site,
  batchId,
  hydrated,
  check,
}: {
  context: BrowserContext
  site: string
  batchId: string
  hydrated: (page: Page) => Promise<unknown>
  check: (name: string, ok: boolean, detail?: unknown) => void
}) {
  const write = async (method: string, path: string, data: unknown) => {
    const response = await context.request.fetch(site + '/api' + path, { method, data })
    if (!response.ok())
      throw new Error(`editor fixture refused ${response.status()}: ${await response.text()}`)
    return response.json()
  }
  const groups = (await write('PUT', `/assessment/batches/${batchId}/score-groups`, {
    expectedVersion: 1,
    groups: [{ name: 'Editor group', parentGroupId: null, cap: '10.00', floor: null }],
  })) as { groups: { id: string }[] }
  const offered = await context.request.get(
    `${site}/api/assessment/batches/${batchId}/item-options`,
  )
  const options = (await offered.json()) as { orgTypes: { id: string }[]; roles: { id: string }[] }
  const stage = {
    id: 'review',
    selector: {
      kind: 'roleAt',
      nodeTypeId: options.orgTypes[0]!.id,
      roleIds: [options.roles[0]!.id],
    },
    quorum: { type: 'any' },
  }
  const title = 'RSC editor first paint'
  const { item } = (await write('POST', `/assessment/batches/${batchId}/items`, {
    itemType: 'evidence',
    title,
    scoreGroupId: groups.groups[0]!.id,
    maxEntries: 1,
    config: {
      entryChannels: ['participant'],
      formConfig: { fields: [] },
      scoringConfig: {
        version: 1,
        calculator: { ref: 'fixed@1', config: { value: '3.00' } },
        aggregator: { ref: 'sum@1', config: {} },
        recognitions: {},
        bindings: {},
      },
      reviewPolicy: { normal: { stages: [stage] }, escalation: { stages: [] } },
    },
  })) as { item: { id: string } }
  for (const { name, search, whole } of PAGES)
    for (const width of [1440, 1024, 390]) {
      const page = await context.newPage()
      await page.setViewportSize({ width, height: 900 })
      let release: () => void = () => {}
      const held = new Promise<void>((resolve) => {
        release = resolve
      })
      const errors: string[] = []
      page.on('pageerror', (error) => errors.push(error.message))
      /** where every named thing in sight of the page stands, and whether the question is named on it */
      const drawn = () =>
        page.evaluate<{ titled: boolean; places: Record<string, number[]> }>(String.raw`(() => {
        const places = {}
        for (const node of document.querySelectorAll('main [data-testid]')) {
          const box = node.getBoundingClientRect()
          if (box.width > 0 && box.height > 0) places[node.dataset.testid] = [box.x, box.y, box.width, box.height]
        }
        const words = [...document.querySelectorAll('main h1, main h2, main p, main span, main textarea, main input')]
        return { titled: words.some((node) => (node.value ?? node.textContent) === ${JSON.stringify(title)}), places }
      })()`)
      try {
        let takenOver = false
        await page.route('**/assets/*.js', async (route) => {
          if (takenOver) await new Promise((resolve) => setTimeout(resolve, LATE_MS))
          else await held
          await route.continue()
        })
        await page.goto(
          `${site}/assessment/batches/${batchId}/items?question=${item.id}${search}`,
          {
            waitUntil: 'commit',
          },
        )
        await page.getByTestId(whole).filter({ visible: true }).waitFor({ state: 'visible' })
        const before = await drawn()
        takenOver = true
        release()
        await hydrated(page)
        await page.waitForTimeout(250)
        const after = await drawn()
        // each that is somewhere else by then, with where it was and where it is
        const moved = Object.entries(before.places).flatMap(([id, place]) => {
          const now = after.places[id]
          return place.some((value, at) => Math.abs(value - (now?.[at] ?? Infinity)) > 1)
            ? [[id, place, now]]
            : []
        })
        const names = (one: typeof before) => Object.keys(one.places).toSorted().join(' ')
        check(
          `keeps a question that is ${name} as it was drawn through hydration (${width}px)`,
          before.titled &&
            after.titled &&
            names(before) === names(after) &&
            moved.length === 0 &&
            errors.length === 0,
          {
            titled: [before.titled, after.titled],
            names: [names(before), names(after)],
            moved,
            errors,
          },
        )
      } finally {
        release()
        await page.close()
      }
    }
  await context.close()
}
