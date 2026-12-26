import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { useWorkspaceCapabilities, WorkspaceCapabilityScope } from '@qualy/web-runtime'
import {
  assessmentStubs,
  batch,
  BATCH_ID,
  BatchContextBar,
  type BatchDto,
  PAGES,
} from './support/batch-pages.tsx'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// What the open round offers the rail, by what its reader may do in it.

describe('what the open round offers the rail', () => {
  function Published() {
    const capabilities = useWorkspaceCapabilities()
    return (
      <output
        data-testid="published"
        data-values={
          capabilities.status === 'ready' ? [...capabilities.values].sort().join(' ') : 'loading'
        }
      />
    )
  }
  const open = (capabilities: BatchDto['capabilities']) =>
    renderScreen({
      client: fakeClient({
        app: { getManifest: () => Effect.succeed({ ...emptyManifest(), pages: PAGES }) },
        assessment: assessmentStubs({
          getBatch: () => Effect.succeed({ batch: batch({ manageable: false, capabilities }) }),
        }),
      }),
      routes: [
        {
          path: '/assessment/batches/:batchId',
          element: (
            <WorkspaceCapabilityScope>
              <BatchContextBar />
              <Published />
            </WorkspaceCapabilityScope>
          ),
        },
      ],
      route: `/assessment/batches/${BATCH_ID}`,
    })
  const none = {
    personal: false,
    review: false,
    record: false,
    manage: false,
    redetermine: false,
    readAll: false,
    statistics: false,
  }

  // re-determining reads the accounts it covers (ruling of 2026-09-25 #33),
  // so the results and the claims are offered without the roster's own doors
  for (const held of ['redetermine', 'readAll'] as const)
    it(`offers the results and every claim to whoever holds ${held} here, and no administration with them`, async () => {
      await open({ ...none, [held]: true })
      await expect
        .element(page.getByTestId('published'))
        .toHaveAttribute('data-values', 'assessment/claims assessment/results')
    })

  // recording reads the accounts it covers too (assessment-design §30 #12),
  // and none of the claims beside them
  it('offers the results to whoever records here, beside the record page', async () => {
    await open({ ...none, record: true })
    await expect
      .element(page.getByTestId('published'))
      .toHaveAttribute('data-values', 'assessment/record assessment/results')
  })

  // the round's figures over some of its units, and nobody's account with them
  // (§32.121 ⑥); whoever runs the round has them without being given them
  it('offers the statistics to whoever was given them, and to whoever runs the round', async () => {
    await open({ ...none, statistics: true })
    await expect
      .element(page.getByTestId('published'))
      .toHaveAttribute('data-values', 'assessment/statistics')
  })

  it('offers nothing of the results to a reviewer', async () => {
    await open({ ...none, review: true })
    await expect
      .element(page.getByTestId('published'))
      .toHaveAttribute('data-values', 'assessment/review')
  })
})
