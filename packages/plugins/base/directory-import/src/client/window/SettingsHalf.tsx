import { useMemo } from 'react'
import * as stylex from '@stylexjs/stylex'
import { FileSpreadsheetIcon } from 'lucide-react'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { Field } from '@qualy/ui/admin'
import { Input } from '@qualy/ui/input'
import { linkStyles } from '@qualy/ui/link-styles'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { UnitField } from '@qualy/web-table/unit-field'
import { NAME, NUMBER } from './model.ts'
import type { Errand } from './use-import.ts'
import * as m from '#messages'

// What is said of a file before it is brought in: what kind of people they
// are, which unit they all stand under, and which column holds what.

const NONE = 'none'

const styles = stylex.create({
  form: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexDirection: 'column',
    gap: 18,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    scrollbarWidth: 'thin',
    paddingBlock: '18px 24px',
    paddingInline: { default: 22, [breakpoints.phone]: layout.pageGutter },
  },
  file: {
    display: 'flex',
    alignItems: 'center',
    gap: 11,
    padding: 12,
    borderRadius: tokens.radiusLg,
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
    backgroundColor: tokens.surface,
  },
  glyph: { width: 20, height: 20, flexShrink: 0, color: tokens.mutedForeground },
  words: { minWidth: 0, flexGrow: 1 },
  filename: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 14,
    lineHeight: '20px',
    fontWeight: 500,
  },
  under: { display: 'block', fontSize: 13, lineHeight: '19px', color: tokens.mutedForeground },
  two: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr) 104px',
    alignItems: 'start',
    gap: 12,
  },
  part: { display: 'flex', flexDirection: 'column', gap: 10 },
  name: { margin: 0, fontSize: 14, lineHeight: '20px', fontWeight: 600 },
  columns: {
    display: 'grid',
    gridTemplateColumns: '96px minmax(0, 1fr)',
    alignItems: 'center',
    columnGap: 12,
    rowGap: 9,
    fontSize: 14,
  },
  column: { display: 'contents' },
  whole: { width: '100%' },
  wanted: { marginInlineStart: 3, color: tokens.danger },
})

export function SettingsHalf({ errand }: { errand: Errand }) {
  const { options, uploaded, table, sheets } = errand
  const number = useTerm(authTerms.businessNumber)
  const units = useMemo(() => {
    const kinds = new Map(options.orgTypes.map(({ id, name }) => [id, name]))
    return options.units.map(({ id, name, parentId, orgTypeId }) => ({
      id,
      name,
      parentId,
      kind: kinds.get(orgTypeId),
      many: 0,
      within: 0,
    }))
  }, [options])
  const headers = table?.headers ?? []
  const column = (key: string, name: string, wanted: boolean) => (
    <label key={key} {...stylex.props(styles.column)}>
      <span>
        {name}
        {wanted && (
          <span aria-hidden {...stylex.props(styles.wanted)}>
            *
          </span>
        )}
      </span>
      <Select
        value={errand.columnOf(key) === '' ? NONE : errand.columnOf(key)}
        onValueChange={(next) => errand.setColumn(key, next === NONE ? '' : next)}
      >
        <SelectTrigger
          size="sm"
          aria-label={m.win_columnOf({ name })}
          data-testid={`column-${key}`}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>{m.win_unused()}</SelectItem>
          {headers.map(({ column: letter, text }) => (
            <SelectItem key={letter} value={letter}>
              {m.win_column({ letter, text })}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </label>
  )
  return (
    <div {...stylex.props(styles.form)}>
      <div {...stylex.props(styles.file)}>
        <FileSpreadsheetIcon aria-hidden {...stylex.props(styles.glyph)} />
        <span {...stylex.props(styles.words)}>
          <span title={uploaded?.filename} {...stylex.props(styles.filename)}>
            {uploaded?.filename}
          </span>
          {table !== undefined && (
            <span {...stylex.props(styles.under)}>{m.win_rows({ count: table.rowCount })}</span>
          )}
        </span>
        <button type="button" onClick={errand.drop} {...stylex.props(linkStyles.link)}>
          {m.win_replace()}
        </button>
      </div>
      <div {...stylex.props(styles.two)}>
        <Field label={m.sheet_label()}>
          {(id) => (
            <Select value={errand.sheet} onValueChange={errand.setSheet}>
              <SelectTrigger id={id}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {sheets.map(({ name }) => (
                  <SelectItem key={name} value={name}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </Field>
        <Field label={m.win_headerRow()}>
          {(id) => (
            <Input
              id={id}
              inputMode="numeric"
              value={errand.headerRow}
              onChange={(event) => errand.setHeaderRow(event.currentTarget.value)}
            />
          )}
        </Field>
      </div>
      <Field label={m.win_userType()} required>
        {(id) => (
          <Select value={errand.userTypeId} onValueChange={errand.setUserTypeId}>
            <SelectTrigger id={id} data-testid="import-user-type">
              <SelectValue placeholder={m.win_pickType()} />
            </SelectTrigger>
            <SelectContent>
              {options.userTypes.map(({ id: typeId, name }) => (
                <SelectItem key={typeId} value={typeId}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>
      <Field label={m.win_under()} hint={m.win_underHint()} required>
        {(id) => (
          <UnitField
            id={id}
            label={m.win_under()}
            placeholder={m.win_pickUnit()}
            units={units}
            chosen={errand.unitId}
            onChoose={errand.setUnitId}
          />
        )}
      </Field>
      <div {...stylex.props(styles.part)}>
        <h3 {...stylex.props(styles.name)}>{m.win_columns()}</h3>
        <div {...stylex.props(styles.columns)}>
          {column(NAME, m.record_columnName(), true)}
          {column(NUMBER, number, true)}
          {errand.levels.map(({ id, name }) => column(id, name, false))}
        </div>
      </div>
    </div>
  )
}
