import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { LinkIcon } from 'lucide-react'
import { Few } from '@qualy/ui/few'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLocale } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { KindSign } from '../kinds.tsx'
import type { Previewed } from '../preview/previewed.ts'
import { type AskedLine, filedLines, judgedLines } from './asked.ts'
import { Part, Quiet } from './Part.tsx'
import { questionSheet } from './shape.stylex.ts'
import * as m from '#messages'

// What a question asks for, and beside it what whoever judges a claim settles:
// two lists, for the two are different people's. Where one starts from the
// other both carry the same sign, and light up together.

const styles = stylex.create({
  lists: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'repeat(2, minmax(0, 1fr))',
      [questionSheet.middling]: 'minmax(0, 1fr)',
      [questionSheet.narrow]: 'minmax(0, 1fr)',
    },
    columnGap: 40,
    rowGap: 26,
  },
  single: { gridTemplateColumns: 'minmax(0, 560px)' },
  heading: {
    margin: 0,
    fontSize: { default: 13, [breakpoints.phone]: 15 },
    lineHeight: '20px',
    fontWeight: 600,
  },
  note: { marginInlineStart: 9, fontWeight: 400, color: tokens.surfaceMutedForeground },
  list: {
    margin: 0,
    marginBlockStart: 6,
    padding: 0,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
    listStyle: 'none',
  },
  line: {
    display: 'flex',
    minHeight: { default: 42, [breakpoints.phone]: 50 },
    alignItems: 'center',
    gap: 9,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    backgroundImage: 'linear-gradient(90deg, transparent, transparent)',
  },
  near: {
    backgroundImage: `linear-gradient(90deg, color-mix(in oklab, ${tokens.success} 14%, transparent), transparent)`,
  },
  name: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: 500,
  },
  star: { marginInlineStart: -5, flexShrink: 0, fontWeight: 500, color: tokens.danger },
  link: { display: 'inline-flex', flexShrink: 0, color: tokens.successForeground },
  glyph: { width: 13, height: 13 },
  says: {
    minWidth: 0,
    marginInlineStart: 'auto',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    paddingInlineStart: 12,
    fontSize: { default: 13.5, [breakpoints.phone]: 14.5 },
    color: tokens.surfaceMutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
})

export function FieldsPart({
  reading: { draft, contract },
  onEdit,
}: {
  reading: Previewed
  onEdit?: (() => void) | undefined
}) {
  const locale = useLocale()
  const [near, setNear] = useState<string | null>(null)
  if (draft.mode === 'automatic') return null
  const filed = filedLines(draft, contract, locale)
  const judged = judgedLines(draft, contract, locale)
  const by = draft.participant ? 'person' : 'staff'
  const list = (name: string, note: string, lines: readonly AskedLine[], testId: string) =>
    lines.length > 0 && (
      <div>
        <h4 {...stylex.props(styles.heading)}>
          {name}
          <span {...stylex.props(styles.note)}>{note}</span>
        </h4>
        <Few
          list={lines}
          most={8}
          words={{
            all: (count) => m.question_allFields({ count }),
            less: commonMessages.action_fold(),
          }}
        >
          {(shown) => (
            <ul data-testid={testId} {...stylex.props(styles.list)}>
              {shown.map((line) => (
                <Line
                  key={line.key}
                  line={line}
                  near={line.link !== null && line.link === near}
                  onNear={setNear}
                />
              ))}
            </ul>
          )}
        </Few>
      </div>
    )
  return (
    <Part name={m.question_fields()} onEdit={onEdit} data-testid="question-fields">
      {filed.length + judged.length === 0 ? (
        <Quiet>{m.question_noFields()}</Quiet>
      ) : (
        <div
          {...stylex.props(
            styles.lists,
            (filed.length === 0 || judged.length === 0) && styles.single,
          )}
        >
          {list(
            m.question_filed(),
            m.question_filedNote({ count: filed.length, by }),
            filed,
            'question-filed',
          )}
          {list(
            m.question_judged(),
            m.question_judgedNote({ count: judged.length, by }),
            judged,
            'question-judged',
          )}
        </div>
      )}
    </Part>
  )
}

function Line({
  line: { type, label, required, says, whole, link },
  near,
  onNear,
}: {
  line: AskedLine
  near: boolean
  onNear: (link: string | null) => void
}) {
  const name = label === '' ? m.items_fieldUnnamed() : label
  return (
    <li
      data-link={link ?? undefined}
      onPointerEnter={link === null ? undefined : () => onNear(link)}
      onPointerLeave={link === null ? undefined : () => onNear(null)}
      {...stylex.props(styles.line, near && styles.near)}
    >
      <KindSign type={type} />
      <span title={name} {...stylex.props(styles.name)}>
        {name}
      </span>
      {required && (
        <span aria-hidden title={m.items_fieldRequired()} {...stylex.props(styles.star)}>
          *
        </span>
      )}
      {link !== null && (
        <span
          role="img"
          aria-label={m.question_linked()}
          title={m.question_linked()}
          {...stylex.props(styles.link)}
        >
          <LinkIcon aria-hidden {...stylex.props(styles.glyph)} />
        </span>
      )}
      <span title={whole} {...stylex.props(styles.says)}>
        {says}
      </span>
    </li>
  )
}
