import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { CheckIcon } from 'lucide-react'
import { FactList, FolioBody, ToldNote } from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '@qualy/web-runtime/when'
import type { CapabilityState, SettingsView, UseView } from '../../api.ts'
import { operatorFacts } from '../facts.ts'
import type { Stage } from '../stage.ts'
import { serviceUpdate } from '../update-words.ts'
import { Budget } from './Budget.tsx'
import { Cell, Rule } from './Cell.tsx'
import { Days, Figures } from './Figures.tsx'
import { grid } from './grid.ts'
import { Plug } from './Plug.tsx'
import * as m from '#messages'

// AI for the whole institution at a glance: what is opened and who works for
// it, how much it is used, and what was agreed to. Before it is turned on it
// says instead what it would do and what it takes.

const styles = stylex.create({
  lead: {
    margin: 0,
    fontSize: 16,
    lineHeight: '27px',
    fontWeight: 500,
    textWrap: 'var(--q-tidy-wrap)',
  },
  promises: {
    display: 'grid',
    gap: 8,
    margin: 0,
    marginBlockStart: 14,
    padding: 0,
    listStyle: 'none',
  },
  promise: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    color: tokens.surfaceMutedForeground,
  },
  tick: { width: 16, height: 16, flexShrink: 0, strokeWidth: 2.6, color: tokens.success },
})

const link = (name: string, onPress: () => void) => (
  <button type="button" onClick={onPress} {...stylex.props(linkStyles.link)}>
    {name}
  </button>
)

/** what has to be known of all of it before anything else */
function Told({
  settings,
  stage,
  spent,
  onReview,
}: {
  settings: SettingsView
  stage: Stage
  spent: UseView['budget'] | null
  onReview: () => void
}) {
  const { service } = settings
  const note: ReactNode =
    stage === 'before' ? (
      !service.available && (
        <ToldNote due data-testid="ai-unconfigured">
          {m.told_unconfigured()}
        </ToldNote>
      )
    ) : stage === 'off' ? (
      !service.available ? (
        <ToldNote due data-testid="ai-unconfigured">
          {m.told_unconfigured()}
        </ToldNote>
      ) : (
        <ToldNote>{m.told_off()}</ToldNote>
      )
    ) : stage === 'paused' ? (
      <ToldNote
        due
        data-testid="ai-paused"
        {...(service.available ? { act: link(m.told_review(), onReview) } : {})}
      >
        {service.available ? serviceUpdate(service) : m.told_unavailable()}
      </ToldNote>
    ) : service.takesEffect !== null ? (
      <ToldNote due data-testid="ai-planned" act={link(m.told_review(), onReview)}>
        {serviceUpdate(service)}
      </ToldNote>
    ) : spent !== null ? (
      <ToldNote due data-testid="ai-spent">
        {m.budget_spent({ days: spent.days })}
      </ToldNote>
    ) : (
      settings.capabilities.length > 0 &&
      !settings.capabilities.some(({ enabled }) => enabled) && (
        <ToldNote>{m.ability_noneOpen()}</ToldNote>
      )
    )
  if (note === false) return null
  return (
    <>
      <div {...stylex.props(grid.across)}>{note}</div>
      <Rule />
    </>
  )
}

export function OverviewSheet({
  settings,
  stage,
  use,
  onOpen,
  onTurn,
  onReview,
  onReviewAll,
  onRead,
  onEdit,
}: {
  settings: SettingsView
  stage: Stage
  /** missing while it is being counted, null where it could not be */
  use: UseView | undefined | null
  onOpen: (code: string) => void
  onTurn: (ability: CapabilityState, on: boolean) => void
  onReview: (ability: CapabilityState) => void
  onReviewAll: () => void
  /** to the agreement in full */
  onRead: () => void
  onEdit: () => void
}) {
  const when = useWhen()
  const { service, details, operator, version, providers, capabilities } = settings
  const { confirmed } = service
  const spent = stage === 'on' && use?.budget.spent === true ? use.budget : null
  const run = operatorFacts(operator)
  const moved = stage === 'paused' && service.added.some((key) => key.startsWith('destination:'))
  const sum = (days: readonly number[]) => days.reduce((all, one) => all + one, 0)
  const operatorCell = run !== null && (
    <Cell side="right" name={m.operator_title()}>
      <FactList of={run} />
    </Cell>
  )
  const plug = (
    <Plug
      abilities={capabilities}
      providers={service.available ? providers : []}
      stage={stage}
      spent={spent !== null}
      moved={moved}
      onOpen={onOpen}
      onTurn={onTurn}
      onReview={onReview}
    />
  )
  return (
    <FolioBody data-testid="ai-overview">
      <div {...stylex.props(grid.room)}>
        <div data-plug="" {...stylex.props(grid.grid)}>
          <Told settings={settings} stage={stage} spent={spent} onReview={onReviewAll} />
          {stage === 'before' ? (
            <>
              <Cell side="left">
                <p {...stylex.props(styles.lead)}>{m.lead()}</p>
                <ul {...stylex.props(styles.promises)}>
                  {[m.promise_confirmed(), m.promise_own(), m.promise_off()].map((promise) => (
                    <li key={promise} {...stylex.props(styles.promise)}>
                      <CheckIcon aria-hidden {...stylex.props(styles.tick)} />
                      {promise}
                    </li>
                  ))}
                </ul>
              </Cell>
              {service.available ? (
                <Cell side="right" name={m.prepare_title()}>
                  <FactList
                    of={[
                      [m.field_legalName(), m.field_legalNameHint()],
                      [m.field_department(), m.prepare_department()],
                      [m.field_contactShort(), m.field_contactHint()],
                    ]}
                  />
                </Cell>
              ) : (
                operatorCell || <div />
              )}
              <Rule />
              {plug}
              <Rule />
              <Cell side="left" name={m.view_agreement()} tools={link(m.agreed_read(), onRead)}>
                <FactList
                  of={[
                    [m.agreed_name(), m.agreement_name()],
                    [m.agreed_version(), version],
                  ]}
                />
              </Cell>
              {service.available && operatorCell}
            </>
          ) : (
            <>
              {plug}
              {use !== null && (
                <>
                  <Rule />
                  <Cell side="left" name={m.use_title()} data-testid="ai-use">
                    <Figures
                      of={[
                        { what: m.use_people(), unit: m.unit_people(), many: use?.people },
                        {
                          what: m.use_asked(),
                          unit: m.unit_times(),
                          many: use === undefined ? undefined : sum(use.days),
                        },
                        {
                          what: m.use_done(),
                          unit: m.unit_acts(),
                          many:
                            use === undefined
                              ? undefined
                              : sum(
                                  use.capabilities.flatMap(({ operations }) =>
                                    operations.map(({ count }) => count),
                                  ),
                                ),
                        },
                      ]}
                    />
                    <Days starts={use?.starts} days={use?.days} />
                  </Cell>
                  <Cell
                    side="right"
                    name={m.budget_title()}
                    {...(use === undefined
                      ? {}
                      : { note: m.budget_days({ days: use.budget.days }) })}
                    data-testid="ai-budget"
                  >
                    <Budget budget={use?.budget} stage={stage} />
                  </Cell>
                </>
              )}
              <Rule />
              <Cell side="left" name={m.view_agreement()} tools={link(m.agreed_read(), onRead)}>
                <FactList
                  of={[
                    [m.agreed_version(), confirmed?.version ?? version],
                    confirmed !== null && [m.agreed_at(), when.moment(Date.parse(confirmed.at))],
                    confirmed !== null && [m.agreed_by(), confirmed.by.displayName],
                  ]}
                />
              </Cell>
              {spent !== null && run !== null ? (
                operatorCell
              ) : (
                <Cell
                  side="right"
                  name={m.institution_title()}
                  tools={link(m.institution_edit(), onEdit)}
                >
                  <FactList
                    of={[
                      [m.field_legalName(), details?.legalName],
                      [m.field_department(), details?.department],
                      [m.field_contactShort(), details?.contact],
                    ]}
                  />
                </Cell>
              )}
            </>
          )}
        </div>
      </div>
    </FolioBody>
  )
}
