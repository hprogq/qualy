import * as stylex from '@stylexjs/stylex'
import { ArrowUpIcon, Trash2Icon } from 'lucide-react'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import type { StageDraft } from '../../editor/draft/shape.ts'
import type { ItemOptions } from '../../options.ts'
import { Chips, Form, FormFoot, Labelled, Line, SmallKey } from '../fields/forms/parts.tsx'
import * as m from '#messages'

const styles = stylex.create({
  sign: { width: 14, height: 14 },
  later: { fontSize: 13.5, lineHeight: '22px', color: 'var(--q-muted-foreground)' },
})

/** as long as the name of a step may be */
const NAME_MOST = 50

/** one step of a way through review: what it is called, who takes it, and by how many of them */
export function StepForm({
  step,
  options,
  last,
  onChange,
  onRemove,
  onAbove,
}: {
  step: StageDraft
  options: ItemOptions
  /** its way ends with it */
  last: boolean
  onChange: (next: StageDraft) => void
  onRemove: () => void
  /** puts another one before it, where nothing can be hovered */
  onAbove?: (() => void) | undefined
}) {
  const put = (next: Partial<StageDraft>) => onChange({ ...step, ...next })
  const nearest = step.kind === 'nearestRole'
  return (
    <Form testId="step-form">
      <Labelled name={m.items_stageLabel()} single>
        <Line
          testId="step-name"
          value={step.label}
          most={NAME_MOST}
          hint={m.setup_stepHint()}
          first={step.label.trim() === ''}
          onChange={(label) => put({ label })}
        />
      </Labelled>
      <Labelled name={m.setup_stepKind()} sub={nearest ? m.setup_stepNearestSays() : undefined}>
        <ToggleGroup
          aria-label={m.setup_stepKind()}
          shape="field"
          fill
          value={step.kind}
          onValueChange={(next) =>
            next !== '' && next !== step.kind && put({ kind: next as StageDraft['kind'] })
          }
        >
          <ToggleGroupItem value="roleAt">{m.setup_stepAtLevel()}</ToggleGroupItem>
          <ToggleGroupItem value="nearestRole">{m.setup_stepUpward()}</ToggleGroupItem>
        </ToggleGroup>
      </Labelled>
      {!nearest && (
        <Labelled name={m.setup_stepLevel()}>
          <Chips
            single
            chips={options.orgTypes.map(({ id, name }) => ({
              value: id,
              name,
              on: id === step.nodeTypeId,
            }))}
            onTurn={(nodeTypeId) => put({ nodeTypeId })}
          />
        </Labelled>
      )}
      <Labelled name={m.setup_stepRoles()}>
        {nearest ? (
          <Chips
            single
            chips={options.roles.map(({ id, name }) => ({
              value: id,
              name,
              on: id === step.roleId,
            }))}
            onTurn={(roleId) => put({ roleId })}
          />
        ) : step.nodeTypeId === '' ? (
          <span {...stylex.props(styles.later)}>{m.setup_stepRolesLater()}</span>
        ) : (
          <Chips
            chips={options.roles.map(({ id, name }) => ({
              value: id,
              name,
              on: step.roleIds.includes(id),
            }))}
            onTurn={(id) =>
              put({
                roleIds: options.roles
                  .map((role) => role.id)
                  .filter((one) => (one === id) !== step.roleIds.includes(one)),
              })
            }
          />
        )}
      </Labelled>
      {step.chain === 'escalation' && (
        <Labelled
          name={m.items_mode()}
          sub={
            last
              ? m.setup_owedStepLast()
              : step.participation === 'all'
                ? m.setup_stepAllSays()
                : undefined
          }
        >
          <ToggleGroup
            aria-label={m.items_mode()}
            shape="field"
            fill
            value={step.participation}
            onValueChange={(next) =>
              next !== '' && put({ participation: next as StageDraft['participation'] })
            }
          >
            <ToggleGroupItem value="any">{m.setup_stepAny()}</ToggleGroupItem>
            <ToggleGroupItem value="all" disabled={last && step.participation !== 'all'}>
              {m.question_together()}
            </ToggleGroupItem>
          </ToggleGroup>
        </Labelled>
      )}
      <FormFoot>
        <SmallKey danger onClick={onRemove}>
          <Trash2Icon aria-hidden {...stylex.props(styles.sign)} />
          {m.setup_stepRemove()}
        </SmallKey>
        {onAbove !== undefined && (
          <SmallKey onClick={onAbove}>
            <ArrowUpIcon aria-hidden {...stylex.props(styles.sign)} />
            {m.setup_stepAbove()}
          </SmallKey>
        )}
      </FormFoot>
    </Form>
  )
}
