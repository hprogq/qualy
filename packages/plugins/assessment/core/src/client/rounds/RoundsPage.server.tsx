import { firstScreen } from '@qualy/web-rsc/first-screen'
import { settle, within } from '@qualy/web-rsc/queries'
import { drawnAhead, renderRequest } from '@qualy/web-rsc/request'
import { readsOf } from '@qualy/web-rsc/reads'
import { assessmentApi } from '../api.ts'
import type { GivenCuts } from './Broken.tsx'
import { cutsOf } from './cuts.ts'
import { frontRead, listRead, roundsPlaceOf } from './reads.ts'
import type { FrontRounds } from './round.ts'
import { ListOutline } from './ListOutline.tsx'
import { RoundsList } from './RoundsList.tsx'
import { RoundsOutline } from './RoundsOutline.tsx'
import RoundsPage from './RoundsPage.tsx'
import { drawnSaid } from './view.ts'

// The page of rounds as a server draws it (docs/adr/0012-rsc-data-mode.md):
// the way its reader last looked at it, with what that way shows, and with
// where the names on it were broken over their lines, since a browser may
// know its words by another dictionary.

/** how long the names are waited for beyond what the page is: as long as the page itself may be */
const NAMES_WAIT_MS = 6_000

const cutsIn = ({ running, drafts, ended }: FrontRounds): GivenCuts =>
  Object.fromEntries(
    [...running.items, ...drafts.items, ...ended.items].map(({ name }) => [name, cutsOf(name)]),
  )

export default function Rounds() {
  const { url, cookie, width } = renderRequest()
  const place = roundsPlaceOf((key) => url.searchParams.get(key))
  // a phone has no table, whatever was chosen elsewhere
  const hand = width !== undefined && width.px < 768
  const drawn = drawnSaid(cookie)
  const view = !hand && (place.listed || drawn.view === 'list') ? 'list' : 'front'
  const outline = view === 'list' ? <ListOutline drawn={drawn} /> : <RoundsOutline drawn={drawn} />
  return firstScreen(outline, async () => {
    const reads = readsOf(assessmentApi, 'assessment')
    if (view === 'list') {
      const input = listRead(place)
      return {
        // whoever opens the page as a table has it with the page
        page: <RoundsPage drawn={drawn} table={RoundsList} />,
        reads: [reads.one('listRounds', input, (client) => client.assessment.listRounds(input))],
      }
    }
    const front = (q: string) => {
      const input = frontRead(q)
      return reads.one('frontRounds', input, (client) => client.assessment.frontRounds(input))
    }
    const all = front('')
    const asked = place.q === '' ? [all] : [all, front(place.q)]
    // nobody has gone there yet, and nothing is read for it
    const answered =
      drawnAhead() !== undefined
        ? undefined
        : await within(Promise.all(asked.map(({ exit }) => exit)), NAMES_WAIT_MS)
    const cuts = Object.assign(
      {},
      ...(answered ?? []).map((exit) => {
        const read = settle(exit)
        return read.kind === 'answer' ? cutsIn(read.value as FrontRounds) : {}
      }),
    ) as GivenCuts
    return { page: <RoundsPage drawn={drawn} cuts={cuts} />, reads: asked }
  })
}
