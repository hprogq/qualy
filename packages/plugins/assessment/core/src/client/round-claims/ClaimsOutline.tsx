'use client'

import * as stylex from '@stylexjs/stylex'
import { ArrowLeftIcon, DownloadIcon } from 'lucide-react'
import {
  Bone,
  OutlineRows,
  OutlineStrip,
  OutlineTable,
  type OutlineColumn,
  Wave,
} from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import {
  FolioOutline,
  HandBlock,
  HandHead,
  OutlineKey,
  OutlineSeek,
  OutlineTabs,
} from '../outline/FolioOutline.tsx'
import { HandListOutline } from '../outline/HandListOutline.tsx'
import type { ClaimsPlace } from './reads.ts'
import * as m from '#messages'

// The claims of a round before they are here, as the address says they are
// going to be read: the list, what each field holds, or what is to check.

const styles = stylex.create({
  // ---- what each field holds ----
  field: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 32,
    rowGap: 12,
    marginInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
    paddingBlock: 20,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  named: {
    display: 'flex',
    flexDirection: 'column',
    gap: 9,
    paddingBlockStart: 5,
    flexBasis: { default: 168, [breakpoints.phone]: '100%' },
  },
  values: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexBasis: { default: 320, [breakpoints.phone]: '100%' },
    flexDirection: 'column',
  },
  value: { display: 'flex', height: 32, alignItems: 'center', gap: 14 },
  facts: {
    display: { default: 'flex', [breakpoints.phone]: 'none' },
    flexBasis: 268,
    flexDirection: 'column',
    gap: 16,
    paddingBlockStart: 6,
  },
  // ---- what is to check ----
  checks: { display: 'flex', minHeight: '100%' },
  kinds: {
    display: { default: 'flex', [breakpoints.phone]: 'none' },
    boxSizing: 'border-box',
    width: 252,
    flexShrink: 0,
    flexDirection: 'column',
    gap: 6,
    padding: 10,
    borderInlineEndWidth: 1,
    borderInlineEndStyle: 'solid',
    borderInlineEndColor: tokens.divider,
    backgroundColor: tokens.surfaceInset,
  },
  kind: { display: 'flex', height: 56, alignItems: 'center', gap: 12, paddingInline: 12 },
  kindWords: { display: 'flex', flexGrow: 1, flexDirection: 'column', gap: 4, fontSize: 14 },
  found: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexDirection: 'column',
    gap: 14,
    paddingBlock: 22,
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
  },
  group: {
    display: 'flex',
    height: 58,
    alignItems: 'center',
    gap: 18,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  back: { display: 'flex', flexGrow: 1, alignItems: 'center', gap: 6, fontSize: 15 },
  glyph: { width: 19, height: 19 },
  named22: { paddingInline: layout.pageGutter, paddingBlockStart: 10 },
})

const PERSON = { name: '', width: 172, lead: 'box', beside: true } as const
/** as many fields of its own as most questions show at first, none of them named yet */
const OWN: readonly OutlineColumn[] = [
  { width: 176 },
  { width: 212 },
  { width: 122 },
  { width: 96 },
]

const columnsOf = ({ view, itemId }: Pick<ClaimsPlace, 'view' | 'itemId'>) =>
  view === 'acts'
    ? [
        { name: m.records_reviewer(), width: 182 },
        { name: m.records_question(), width: 144 },
        { name: m.records_claim(), width: 164 },
        { name: m.records_opinion(), width: 188 },
        { name: m.records_participant(), width: 160 },
        { name: m.records_done(), width: 142 },
        { name: m.records_verdict(), width: 148 },
      ]
    : [
        { ...PERSON, name: m.queue_person() },
        ...(itemId === null
          ? [
              { name: m.records_question(), width: 138 },
              { name: m.records_claim(), width: 196 },
              { name: m.records_filed(), width: 138 },
            ]
          : OWN),
        { name: m.records_score(), width: 84, figure: true },
        { name: m.records_review(), width: 208, lead: 'ring' as const },
      ]

/** the fields of a question, each with what it holds */
export function FieldsOutline() {
  return [4, 5, 3, 2].map((many, at) => (
    <Wave key={at} at={at * 2} xstyle={styles.field}>
      <div {...stylex.props(styles.named)}>
        <Bone w={64} h={13} />
        <Bone w={44} h={10} />
        <Bone w={86} h={10} />
      </div>
      <div {...stylex.props(styles.values)}>
        {Array.from({ length: many }, (_, row) => (
          <div key={row} {...stylex.props(styles.value)}>
            <Bone w={`${String(34 + ((row * 5) % 4) * 7)}%`} />
            <Bone w={88} h={10} end />
            <Bone w={26} />
            <Bone w={24} h={10} />
          </div>
        ))}
      </div>
      <div {...stylex.props(styles.facts)}>
        <Bone w="86%" h={10} />
        <Bone w="62%" h={10} />
      </div>
    </Wave>
  ))
}

/** the kinds of things to check, and what was found of the first */
export function ChecksOutline() {
  const kinds = [m.records_differ(), m.records_again(), m.records_sameFile(), m.records_movedKind()]
  return (
    <div {...stylex.props(styles.checks)}>
      <div {...stylex.props(styles.kinds)}>
        {kinds.map((name, at) => (
          <div key={name} {...stylex.props(styles.kind)}>
            <Bone w={20} h={20} round />
            <span {...stylex.props(styles.kindWords)}>
              {name}
              <Bone w={[78, 54, 88, 66][at]!} h={9} />
            </span>
            <Bone w={16} />
          </div>
        ))}
      </div>
      <div {...stylex.props(styles.found)}>
        <Bone w={96} h={16} />
        <Bone w="54%" h={11} />
        {[0, 1, 2, 3, 4, 5].map((row) => (
          <Wave key={row} at={row} xstyle={styles.group}>
            <Bone w={`${String(26 + ((row * 7) % 4) * 6)}%`} h={13} />
            <Bone w={150} h={10} />
            <Bone w={96} end />
          </Wave>
        ))}
      </div>
    </div>
  )
}

export function ClaimsOutline({
  place,
  quiet = false,
}: {
  place: Pick<ClaimsPlace, 'view' | 'itemId' | 'tab'>
  /** the section it stands in says already that it waits */
  quiet?: boolean
}) {
  const { view, itemId, tab } = place
  const acts = view === 'acts'
  const names = [
    m.records_records(),
    ...(itemId === null ? [] : [m.records_fields()]),
    m.records_checks(),
  ]
  const chosen = tab === 'records' ? 0 : tab === 'fields' && itemId !== null ? 1 : names.length - 1
  const body =
    acts || tab === 'records' ? null : tab === 'fields' && itemId !== null ? (
      <FieldsOutline />
    ) : (
      <ChecksOutline />
    )
  const head = acts ? m.records_acts() : itemId === null ? m.records_all() : undefined
  return (
    <FolioOutline
      quiet={quiet}
      page={m.records_tab()}
      contents={m.records_contents()}
      note={<Bone w={62} h={18} />}
      title={head}
      crumb={itemId !== null && !acts}
      legend={4}
      foot={body === null}
      {...(acts ? {} : { tabs: { names, chosen } })}
      tools={
        <>
          <OutlineSeek hint={m.records_findHint()} wide={310} />
          <OutlineKey icon={DownloadIcon} name={m.records_export()} />
        </>
      }
      hand={
        itemId === null && !acts && tab === 'records' ? (
          <HandHead name={m.records_tab()}>
            <HandBlock row>
              <OutlineSeek hint={m.records_findHint()} />
            </HandBlock>
            <HandListOutline />
          </HandHead>
        ) : (
          <>
            <HandBlock row>
              <span {...stylex.props(styles.back)}>
                <ArrowLeftIcon aria-hidden {...stylex.props(styles.glyph)} />
                {m.records_tab()}
              </span>
              <OutlineKey icon={DownloadIcon} name={m.records_export()} />
            </HandBlock>
            <div {...stylex.props(styles.named22)}>{head ?? <Bone w={140} h={24} />}</div>
            <HandBlock>
              <OutlineStrip legend={3} pieces={48} />
            </HandBlock>
            {!acts && (
              <HandBlock>
                <OutlineTabs names={names} chosen={chosen} />
              </HandBlock>
            )}
            {body ?? (
              <>
                <HandBlock row>
                  <OutlineSeek hint={m.records_findHint()} />
                  <OutlineKey name={m.records_filter()} />
                </HandBlock>
                <OutlineRows lead="ring" />
              </>
            )}
          </>
        )
      }
    >
      {body ?? <OutlineTable columns={columnsOf(place)} facts />}
    </FolioOutline>
  )
}
