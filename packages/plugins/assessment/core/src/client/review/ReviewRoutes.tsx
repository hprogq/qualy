import * as stylex from '@stylexjs/stylex'
import { useList } from '@qualy/web-i18n'
import type { ApiResult } from '@qualy/web-runtime/api'
import { PageLink } from '@qualy/web-runtime'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { assessmentApi } from '../api.ts'
import { stagePlace, stageStaffingNote } from './stage-words.ts'
import * as m from '#messages'

type Stage = ApiResult<typeof assessmentApi, 'assessment', 'previewReviewRoutes'>['stages'][number]

const peopleStyles = stylex.create({
  people: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 14,
    rowGap: 2,
    margin: 0,
    padding: 0,
    listStyleType: 'none',
  },
  no: { color: tokens.mutedForeground, fontVariantNumeric: 'tabular-nums' },
  // a way to the person's own page, marked as one without shouting: the name
  // is being read, and following it is the exception
  link: {
    color: 'inherit',
    textDecorationLine: 'underline',
    textDecorationStyle: 'dashed',
    textDecorationColor: {
      default: `color-mix(in oklab, ${tokens.mutedForeground} 60%, transparent)`,
      ':hover': tokens.foreground,
    },
    textUnderlineOffset: 4,
  },
})

/**
 * The people who can act at a step, each by name and number.
 *
 * The number is what tells two people of one name apart, which is the whole
 * point of asking who holds a claim. A reader who may open the directory
 * follows a name to that person's page; for anybody else it is plain text.
 */
export function ReviewerList({ people }: { people: Stage['reviewers'] }) {
  return (
    <ul {...stylex.props(peopleStyles.people)} data-testid="reviewer-list">
      {people.map((person) => {
        const words = (
          <>
            {person.name}
            {person.businessNo !== null && (
              <span {...stylex.props(peopleStyles.no)}>{` (${person.businessNo})`}</span>
            )}
          </>
        )
        return (
          <li key={person.id} data-testid="reviewer">
            <PageLink
              page="auth/user-detail"
              params={{ userId: person.id }}
              unavailable={<span>{words}</span>}
              {...stylex.props(peopleStyles.link)}
            >
              {words}
            </PageLink>
          </li>
        )
      })}
    </ul>
  )
}

// Both routes of a policy as one person would walk them, in the shape the
// workbench rail draws a route in: numbered steps under the route's name.
// Every step names its people, because the reader is checking a
// configuration and a step with nobody in it is the thing they came to find.

const styles = stylex.create({
  routes: { display: 'flex', flexDirection: 'column', gap: 20 },
  route: { display: 'flex', flexDirection: 'column', gap: 10 },
  routeName: { margin: 0, fontSize: 14, fontWeight: 600 },
  list: {
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
    margin: 0,
    padding: 0,
    listStyleType: 'none',
  },
  step: { display: 'flex', alignItems: 'flex-start', gap: 10 },
  stepNo: {
    marginTop: 1,
    display: 'flex',
    width: 20,
    height: 20,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: '9999px',
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    fontSize: 12,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
  stepBody: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
    gap: 2,
  },
  nameRow: { display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 10, rowGap: 2 },
  name: { fontSize: 14, fontWeight: 500, overflowWrap: 'anywhere' },
  nameSkipped: { fontWeight: 400, color: tokens.mutedForeground },
  place: { fontSize: 12, color: tokens.mutedForeground, overflowWrap: 'anywhere' },
  people: { fontSize: 13, lineHeight: 1.625 },
  quiet: { margin: 0, fontSize: 13, lineHeight: 1.625, color: tokens.mutedForeground },
  missing: { margin: 0, fontSize: 13, lineHeight: 1.625, color: tokens.warningForeground },
})

export function ReviewRoutes({ stages }: { stages: readonly Stage[] }) {
  const listed = useList()
  return (
    <div {...stylex.props(styles.routes)} data-testid="review-routes">
      {(['normal', 'escalation'] as const).map((route) => {
        const steps = stages.filter((stage) => stage.route === route)
        return (
          <section key={route} {...stylex.props(styles.route)}>
            <h4 {...stylex.props(styles.routeName)}>
              {(route === 'normal' ? m.review_routeNormal : m.review_routeEscalation)()}
            </h4>
            {steps.length === 0 ? (
              <p {...stylex.props(styles.quiet)}>{m.review_trackingNoRoute()}</p>
            ) : (
              <ol {...stylex.props(styles.list)}>
                {steps.map((stage, index) => {
                  const place = stagePlace(stage, listed)
                  const skipped = stage.skipped !== null
                  const unstaffed = stageStaffingNote(stage)
                  return (
                    <li
                      key={stage.id}
                      {...stylex.props(styles.step)}
                      data-testid="review-route-step"
                      data-staffed={!skipped && unstaffed === null}
                    >
                      <span aria-hidden {...stylex.props(styles.stepNo)}>
                        {index + 1}
                      </span>
                      <div {...stylex.props(styles.stepBody)}>
                        <div {...stylex.props(styles.nameRow)}>
                          <span {...stylex.props(styles.name, skipped && styles.nameSkipped)}>
                            {stage.label ?? place}
                          </span>
                          {stage.label !== null && place !== '' && (
                            <span {...stylex.props(styles.place)}>{place}</span>
                          )}
                        </div>
                        {skipped ? (
                          <p {...stylex.props(styles.quiet)}>{m.review_trackingSkipped()}</p>
                        ) : unstaffed !== null ? (
                          <p {...stylex.props(styles.missing)}>{unstaffed}</p>
                        ) : (
                          <div {...stylex.props(styles.people)}>
                            <ReviewerList people={stage.reviewers} />
                          </div>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ol>
            )}
          </section>
        )
      })}
    </div>
  )
}
