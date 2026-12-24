import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon } from 'lucide-react'
import { useState } from 'react'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import { AddLevel, AnchorPicker, Choice, LevelRow, Said } from './fields.tsx'
import { wizardStyles } from './styles.ts'
import type { ImportErrand } from './use-import.ts'

const styles = stylex.create({
  // ---- step 3: the columns ---------------------------------------------
  split: {
    display: 'grid',
    minHeight: 0,
    alignItems: 'start',
    gap: 20,
    gridTemplateColumns: 'minmax(0, 1fr) 17rem',
  },
  trio: {
    display: 'grid',
    gap: 12,
    gridTemplateColumns: {
      default: 'repeat(3, minmax(0, 1fr))',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
  },
  pickerSeat: { display: 'flex', height: '14rem', minHeight: 0, flexDirection: 'column' },
  // where the unit is not chosen here but shown and changed elsewhere
  anchorPress: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    height: 40,
    paddingInline: 12,
    borderWidth: 0,
    borderRadius: 10,
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
    backgroundColor: {
      default: tokens.surface,
      ':hover': `color-mix(in oklab, ${tokens.surfaceMuted} 55%, ${tokens.surface})`,
    },
    fontFamily: 'inherit',
    fontSize: 14,
    textAlign: 'start',
    color: 'inherit',
    cursor: 'pointer',
  },
  anchorWord: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  rail: {
    // The answer stays in sight while the form scrolls past it: that is the
    // whole point of drawing the path, and a rail that scrolled away with
    // the dropdown being changed would show it only when it did not matter.
    position: 'sticky',
    insetBlockStart: 0,
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    gap: 12,
    padding: 16,
    borderRadius: 12,
    backgroundColor: tokens.surfaceInset,
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
  },
  railLabel: {
    fontSize: 11.5,
    fontWeight: 600,
    letterSpacing: '0.04em',
    color: tokens.mutedForeground,
  },
  chain: { display: 'flex', minWidth: 0, flexDirection: 'column' },
  chainRow: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 8, fontSize: 13 },
  chainDot: {
    width: 6,
    height: 6,
    flexShrink: 0,
    borderRadius: '9999px',
    backgroundColor: tokens.mutedForeground,
  },
  chainName: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: 500,
  },
  chainFrom: { paddingLeft: 14, fontSize: 12, color: tokens.mutedForeground },
  chainLine: {
    width: 1,
    height: 12,
    marginLeft: 2.5,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 15%, transparent)`,
  },
  hairline: { height: 1, backgroundColor: tokens.divider },
  example: {
    paddingInline: 10,
    paddingBlock: 8,
    borderRadius: 8,
    backgroundColor: tokens.surface,
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
    fontSize: 12,
    lineHeight: 1.5,
    wordBreak: 'break-word',
  },
})

/** the path everybody lands on, as it stands so far */
function PathSoFar({ errand }: { errand: ImportErrand }) {
  const { anchorLabel, headers, levels, typeName } = errand
  const columnName = (column: string) =>
    headers.find((header) => header.column === column)?.text ?? column
  return (
    <div {...stylex.props(styles.chain)}>
      <div {...stylex.props(styles.chainRow)}>
        <span aria-hidden {...stylex.props(styles.chainDot)} />
        <span {...stylex.props(styles.chainName)}>{anchorLabel}</span>
      </div>
      {levels.map((level) => (
        <div key={level.key}>
          <span aria-hidden {...stylex.props(styles.chainLine)} />
          <div {...stylex.props(styles.chainRow)}>
            <span aria-hidden {...stylex.props(styles.chainDot)} />
            <span {...stylex.props(styles.chainName)}>
              {level.orgTypeId === '' ? m.mapping_levelTypeUnset() : typeName(level.orgTypeId)}
            </span>
          </div>
          <span {...stylex.props(styles.chainFrom)}>
            {level.column === ''
              ? m.mapping_columnUnset()
              : m.mapping_levelFrom({ column: columnName(level.column) })}
          </span>
        </div>
      ))}
    </div>
  )
}

/**
 * Which column holds what, and the path its rows stand on.
 *
 * What the reader is building here is a path - everyone under this unit,
 * then a level per column - and a column of dropdowns asks them to assemble
 * that path in their head. So the assembled path is drawn beside the
 * dropdowns, with the file's own first row standing in it, and it is
 * recomputed on every change: beside the form under a pointer, pinned over
 * the buttons under a thumb.
 */
export function MappingStep({ errand, phone }: { errand: ImportErrand; phone: boolean }) {
  const businessNo = useTerm(authTerms.businessNumber)
  const [pickingAnchor, setPickingAnchor] = useState(false)
  const columns = errand.headers.map(({ column, text }) => ({ value: column, label: text }))
  const people = [
    {
      label: m.mapping_displayName(),
      testId: 'column-name',
      value: errand.displayNameColumn,
      options: columns,
      unset: m.mapping_columnUnset(),
      onChange: errand.setDisplayNameColumn,
    },
    {
      label: businessNo,
      testId: 'column-business',
      value: errand.businessNoColumn,
      options: columns,
      unset: m.mapping_columnUnset(),
      onChange: errand.setBusinessNoColumn,
    },
    {
      label: m.mapping_userType(),
      testId: 'user-type',
      value: errand.userTypeId,
      options: errand.userTypes.map(({ id, name }) => ({ value: id, label: name })),
      unset: m.mapping_userTypeUnset(),
      onChange: errand.setUserTypeId,
    },
  ]
  if (phone) {
    return (
      <div {...stylex.props(wizardStyles.stack)}>
        <div {...stylex.props(wizardStyles.card, wizardStyles.cardPad)}>
          <span {...stylex.props(wizardStyles.cardTitle)}>{m.mapping_people()}</span>
          {people.map(({ label, testId, ...choice }) => (
            <Said key={testId} label={label} required>
              <Choice
                {...choice}
                data-testid={testId}
                xstyle={wizardStyles.wide}
                aria-required
                aria-label={label}
              />
            </Said>
          ))}
        </div>
        <div {...stylex.props(wizardStyles.card, wizardStyles.cardPad)}>
          <span {...stylex.props(wizardStyles.cardTitle)}>{m.mapping_levels()}</span>
          <span {...stylex.props(wizardStyles.quiet)}>
            {m.mapping_anchorSaid({ path: errand.anchorLabel })}
          </span>
          <Said label={m.mapping_anchor()}>
            <button
              type="button"
              data-testid="anchor-press"
              {...stylex.props(styles.anchorPress)}
              onClick={() => setPickingAnchor(true)}
            >
              <span {...stylex.props(styles.anchorWord)}>{errand.anchorLabel}</span>
              <ChevronRightIcon size={14} aria-hidden />
            </button>
          </Said>
          {errand.levels.map((level, index) => (
            <LevelRow key={level.key} errand={errand} level={level} no={index + 1} />
          ))}
          <AddLevel onAdd={errand.addLevel} />
        </div>
        {/* Narrow, the tree is not a thing that fits beside a form: it opens
            from the foot, answers the one question, and goes away again. */}
        <FormDialog
          open={pickingAnchor}
          title={m.mapping_anchor()}
          description={m.mapping_anchorHint()}
          onClose={() => setPickingAnchor(false)}
          footer={<Button onClick={() => setPickingAnchor(false)}>{m.mapping_anchorDone()}</Button>}
        >
          <div {...stylex.props(styles.pickerSeat)}>
            <AnchorPicker errand={errand} />
          </div>
        </FormDialog>
      </div>
    )
  }
  return (
    <div {...stylex.props(styles.split)}>
      <div {...stylex.props(wizardStyles.stack)}>
        <div {...stylex.props(styles.trio)}>
          {people.map(({ label, testId, ...choice }) => (
            <Field key={testId} label={label} required>
              {(id, control) => <Choice id={id} {...control} {...choice} data-testid={testId} />}
            </Field>
          ))}
        </div>
        <span {...stylex.props(wizardStyles.quiet)}>{m.mapping_userTypeHint()}</span>

        <div {...stylex.props(wizardStyles.sectionHead)}>
          <span {...stylex.props(wizardStyles.sectionTitle)}>{m.mapping_anchor()}</span>
          <span {...stylex.props(wizardStyles.quiet)}>{m.mapping_anchorHint()}</span>
        </div>
        <div {...stylex.props(styles.pickerSeat)}>
          <AnchorPicker errand={errand} />
        </div>

        <div {...stylex.props(wizardStyles.sectionHead)}>
          <span {...stylex.props(wizardStyles.sectionTitle)}>{m.mapping_levels()}</span>
          <span {...stylex.props(wizardStyles.quiet)}>{m.mapping_levelsHint()}</span>
        </div>
        {errand.levels.map((level) => (
          <LevelRow key={level.key} errand={errand} level={level} />
        ))}
        <div>
          <AddLevel onAdd={errand.addLevel} />
        </div>
      </div>

      {/* The answer to the step, drawn rather than assembled in the
          head: the path everyone lands on, and the file's own first
          row standing in it. */}
      <div {...stylex.props(styles.rail)} data-testid="import-example">
        <span {...stylex.props(styles.railLabel)}>{m.mapping_chain()}</span>
        <PathSoFar errand={errand} />
        <span aria-hidden {...stylex.props(styles.hairline)} />
        <span {...stylex.props(styles.railLabel)}>{m.mapping_example()}</span>
        <span {...stylex.props(styles.example)}>{errand.exampleLine}</span>
      </div>
    </div>
  )
}
