import * as stylex from '@stylexjs/stylex'
import { PlusIcon, XIcon } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { orgNodePicker, type OrgNodePickerContext } from '@qualy/ui-contract'
import { Feedback, RequiredMark } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { UiSlot } from '@qualy/web-runtime'
import * as m from '#messages'
import type { LevelDraft } from './model.ts'
import { wizardStyles } from './styles.ts'
import type { ImportErrand } from './use-import.ts'

// The controls the mapping is made with, on a phone and on a desk.

const styles = stylex.create({
  // Narrow, a label over every control makes three rows into six. The name
  // goes beside what it names, in a column narrow enough to read down.
  said: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 10 },
  saidWord: {
    flexShrink: 0,
    width: '3.5rem',
    fontSize: 12.5,
    color: tokens.surfaceMutedForeground,
  },
  saidSeat: { display: 'flex', minWidth: 0, flexGrow: 1 },
  level: {
    display: 'grid',
    gap: 8,
    gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr) auto',
    alignItems: 'center',
  },
  levelNo: {
    display: 'inline-flex',
    width: 20,
    height: 20,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 6,
    backgroundColor: tokens.surfaceMuted,
    fontSize: 11,
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.surfaceMutedForeground,
  },
  levelPhone: {
    display: 'grid',
    gap: 8,
    gridTemplateColumns: 'auto minmax(0, 1fr) minmax(0, 1fr) auto',
    alignItems: 'center',
  },
})

/** one choice out of a list; nothing chosen shows what is asked for */
export function Choice({
  value,
  options,
  unset,
  onChange,
  ...trigger
}: {
  value: string
  options: readonly { readonly value: string; readonly label: string }[]
  unset: string
  onChange: (value: string) => void
} & Omit<ComponentProps<typeof SelectTrigger>, 'children' | 'onChange' | 'value'>) {
  return (
    <Select value={value === '' ? undefined : value} onValueChange={onChange}>
      <SelectTrigger {...trigger}>
        <SelectValue placeholder={unset} />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** a name beside what it names, which is a phone's shape for a short form */
export function Said({
  label,
  required = false,
  children,
}: {
  label: string
  required?: boolean
  children: ReactNode
}) {
  return (
    <label {...stylex.props(styles.said)}>
      <span {...stylex.props(styles.saidWord)}>
        {label}
        {required && <RequiredMark />}
      </span>
      <span {...stylex.props(styles.saidSeat)}>{children}</span>
    </label>
  )
}

/** the unit everybody in the file stands under */
export function AnchorPicker({ errand: { anchor, setAnchor } }: { errand: ImportErrand }) {
  return (
    <UiSlot
      token={orgNodePicker}
      context={
        {
          value: anchor === null ? [] : [anchor],
          onChange: (ids, picked) => {
            setAnchor(ids[0] ?? null, picked[0] ?? null)
          },
          single: true,
          fill: true,
        } satisfies OrgNodePickerContext
      }
      fallback={<Feedback message={m.mapping_anchorRoot()} />}
    />
  )
}

/** one level of the path: which kind of unit it is, and the column that names it */
export function LevelRow({
  errand,
  level,
  no,
}: {
  errand: ImportErrand
  level: LevelDraft
  /** its number, where the row has no other way to say which it is */
  no?: number
}) {
  return (
    <div {...stylex.props(no === undefined ? styles.level : styles.levelPhone)}>
      {no !== undefined && (
        <span aria-hidden {...stylex.props(styles.levelNo)}>
          {no}
        </span>
      )}
      <Choice
        value={level.orgTypeId}
        options={errand.levelTypes.map(({ id, name }) => ({ value: id, label: name }))}
        unset={m.mapping_levelTypeUnset()}
        aria-label={m.mapping_levelType()}
        xstyle={wizardStyles.wide}
        onChange={(orgTypeId) => errand.setLevel(level.key, { orgTypeId })}
      />
      <Choice
        value={level.column}
        options={errand.headers.map(({ column, text }) => ({ value: column, label: text }))}
        unset={m.mapping_columnUnset()}
        aria-label={m.mapping_columnUnset()}
        xstyle={wizardStyles.wide}
        onChange={(column) => errand.setLevel(level.key, { column })}
      />
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={m.mapping_removeLevel()}
        onClick={() => errand.dropLevel(level.key)}
      >
        <XIcon aria-hidden />
      </Button>
    </div>
  )
}

export function AddLevel({ onAdd }: { onAdd: () => void }) {
  return (
    <Button variant="outline" size="sm" onClick={onAdd}>
      <PlusIcon aria-hidden />
      {m.mapping_addLevel()}
    </Button>
  )
}
