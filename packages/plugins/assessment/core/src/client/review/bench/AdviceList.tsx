import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowRightIcon, PlusIcon, XIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { DatePicker } from '@qualy/ui/date-picker'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { Input } from '@qualy/ui/input'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLocale } from '@qualy/web-i18n'
import { usePickerWords } from '@qualy/web-i18n/picker-words'
import type { EvidenceFieldSpec } from '../../entry/evidence-spec.ts'
import { answerOf, displayValueOf, offeredOptions } from '../../entry/model.ts'
import { Choice } from '../../items/Choice.tsx'
import { suggestionDraftInvalid } from '../decide/suggestion.ts'
import type { ReviewDto } from '../dto.ts'
import { type Advice, filedIn } from './advice.ts'
import * as m from '#messages'

// What single fields of a claim should say instead, as advice to whoever
// filed it: only the fields a reviewer brings in are listed, each beside what
// was filed. Files are not among them: advice never adds evidence.

const styles = stylex.create({
  name: { display: 'flex', alignItems: 'baseline', gap: 8 },
  title: { fontWeight: 500 },
  hint: { fontSize: 13, color: tokens.mutedForeground },
  list: { marginBlockStart: 7, borderRadius: 10, boxShadow: `inset 0 0 0 1px ${tokens.border}` },
  row: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 8,
    rowGap: 4,
    paddingBlock: 6,
    paddingInlineStart: 12,
    paddingInlineEnd: 6,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  field: { minWidth: 0, flexShrink: 1, overflowWrap: 'anywhere' },
  was: {
    minWidth: 0,
    maxWidth: 120,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  arrow: { width: 14, height: 14, flexShrink: 0, color: tokens.mutedForeground },
  control: { flexGrow: 1, flexShrink: 1, flexBasis: 110, minWidth: 0 },
  drop: { marginInlineStart: 'auto' },
  add: {
    height: { default: 36, [breakpoints.phone]: 44 },
    margin: 4,
    paddingInline: 9,
    fontWeight: 400,
    color: tokens.surfaceMutedForeground,
  },
  choice: { display: 'flex', width: '100%', minWidth: 220, gap: 12 },
  choiceSays: {
    minWidth: 0,
    maxWidth: 160,
    marginInlineStart: 'auto',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
})

export function AdviceList({
  review,
  fields,
  advice,
  onChange,
}: {
  review: ReviewDto
  fields: readonly EvidenceFieldSpec[]
  advice: Advice
  onChange: (next: Advice) => void
}) {
  const locale = useLocale()
  const words = usePickerWords()
  // brought in, and still to be filled in
  const [open, setOpen] = useState<readonly string[]>([])
  const listed = fields.filter(
    (field) => Object.hasOwn(advice, field.key) || open.includes(field.key),
  )
  const rest = fields.filter((field) => !listed.includes(field))
  const saysNow = (field: EvidenceFieldSpec) =>
    displayValueOf(field, answerOf(filedIn(review), field.key), {
      yes: m.recognition_yes(),
      no: m.recognition_no(),
    }) || m.claims_blank()
  const set = (key: string, value: string) => onChange({ ...advice, [key]: value })
  const drop = (key: string) => {
    setOpen((current) => current.filter((one) => one !== key))
    onChange(Object.fromEntries(Object.entries(advice).filter(([one]) => one !== key)))
  }
  return (
    <div>
      <div {...stylex.props(styles.name)}>
        <span {...stylex.props(styles.title)}>{m.bench_advice()}</span>
        <span {...stylex.props(styles.hint)}>{m.bench_adviceHint()}</span>
      </div>
      <div {...stylex.props(styles.list)}>
        {listed.map((field) => {
          const said = answerOf(advice, field.key) ?? ''
          const label = m.bench_adviceFor({ name: field.label })
          return (
            <div key={field.key} data-advice={field.key} {...stylex.props(styles.row)}>
              <span {...stylex.props(styles.field)}>{field.label}</span>
              <span title={saysNow(field)} {...stylex.props(styles.was)}>
                {saysNow(field)}
              </span>
              <ArrowRightIcon
                role="img"
                aria-label={m.bench_changedTo()}
                {...stylex.props(styles.arrow)}
              />
              {field.type === 'choice' || field.type === 'boolean' ? (
                <Choice
                  aria-label={label}
                  xstyle={styles.control}
                  value={said}
                  placeholder={m.bench_choose()}
                  options={
                    field.type === 'boolean'
                      ? [
                          { value: 'true', label: m.recognition_yes() },
                          { value: 'false', label: m.recognition_no() },
                        ]
                      : offeredOptions(field).map(({ value, label: name }) => ({
                          value,
                          label: name,
                        }))
                  }
                  onChange={(next) => set(field.key, next)}
                />
              ) : field.type === 'date' ? (
                <DatePicker
                  aria-label={label}
                  value={said === '' ? null : said}
                  placeholder={m.bench_choose()}
                  clearLabel={words.clear}
                  localeTag={locale}
                  monthLabel={words.month}
                  yearLabel={words.year}
                  xstyle={styles.control}
                  onChange={(next) => set(field.key, next ?? '')}
                />
              ) : (
                <Input
                  aria-label={label}
                  aria-invalid={suggestionDraftInvalid(field, said) || undefined}
                  inputMode={
                    field.type === 'integer'
                      ? 'numeric'
                      : field.type === 'decimal'
                        ? 'decimal'
                        : undefined
                  }
                  autoFocus={open.at(-1) === field.key}
                  value={said}
                  wrapperXstyle={styles.control}
                  onChange={(event) => set(field.key, event.target.value)}
                />
              )}
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={m.bench_adviceDrop({ name: field.label })}
                onClick={() => drop(field.key)}
                className={stylex.props(styles.drop).className}
              >
                <XIcon aria-hidden />
              </Button>
            </div>
          )
        })}
        {rest.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className={stylex.props(styles.add).className}>
                <PlusIcon aria-hidden />
                {m.bench_adviceAdd()}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {rest.map((field) => (
                <DropdownMenuItem
                  key={field.key}
                  onSelect={() => setOpen((current) => [...current, field.key])}
                >
                  <span {...stylex.props(styles.choice)}>
                    {field.label}
                    <span {...stylex.props(styles.choiceSays)}>{saysNow(field)}</span>
                  </span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </div>
  )
}
