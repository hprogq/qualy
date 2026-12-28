'use client'
import * as stylex from '@stylexjs/stylex'
import {
  ContentsGap,
  ContentsLine,
  FactWaits,
  FolioBody,
  FolioHead,
  FolioKey,
  FolioPage,
  FolioSheet,
  KeyWaits,
} from '@qualy/ui/folio'
import { Bone, Outline, OutlineLines, waveAt, Words } from '@qualy/ui/outline'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ScreenFill, usePageQueryState } from '@qualy/web-runtime'
import { Budget } from './Budget.tsx'
import { Cell, Rule } from './Cell.tsx'
import { Days, Figures } from './Figures.tsx'
import { grid } from './grid.ts'
import { sizes } from './sizes.stylex.ts'
import { AGREEMENT, CHANGES } from '../stage.ts'
import * as m from '#messages'

// The overview before anybody knows how the institution stands: its parts
// where they are going to be, by their own names.

const styles = stylex.create({
  abilities: { display: 'grid', gap: sizes.gap },
  ability: {
    display: 'grid',
    boxSizing: 'border-box',
    minHeight: sizes.tall,
    gridTemplateColumns: '20px minmax(0, 1fr) 38px',
    alignItems: 'center',
    columnGap: 14,
    paddingBlock: 10,
    paddingInline: 16,
    borderRadius: 12,
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
  },
  name: { lineHeight: '20px' },
  says: { marginBlockStart: 3, fontSize: 13, lineHeight: '19px' },
  card: {
    borderRadius: 12,
    backgroundColor: tokens.surface,
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
  },
  head: {
    paddingBlock: '13px 12px',
    paddingInline: 16,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  company: { fontSize: 12.5, lineHeight: '18px' },
  facts: { paddingBlock: '12px 14px', paddingInline: 16 },
})

const nothing = () => {}

export function OverviewWaiting({ whole = false }: { whole?: boolean }) {
  const [, setView] = usePageQueryState('view', '', { history: 'push' })
  const page = (
    <FolioPage
      title={m.ai_title()}
      opened=""
      lines={
        <>
          <ContentsLine id="overview" tall name={m.view_overview()} chosen onPick={nothing} />
          <ContentsLine id={AGREEMENT} name={m.view_agreement()} chosen={false} onPick={nothing} />
          <ContentsLine id={CHANGES} name={m.view_changes()} chosen={false} onPick={nothing} />
          <ContentsGap />
          <OutlineLines
            lines={[
              { w: 40, head: true },
              { w: 58, figure: true },
              { w: 58, figure: true },
            ]}
          />
        </>
      }
    >
      <FolioSheet>
        <FolioHead
          ruled
          page={m.ai_title()}
          title={m.view_overview()}
          contentsLabel={m.page_choose()}
          handKeys={<FolioKey label={m.view_changes()} onClick={() => setView(CHANGES)} />}
          standing={<Words w={52} />}
          tools={<KeyWaits w={60} />}
        />
        <FolioBody>
          <Outline label={m.ai_loading()} xstyle={grid.room}>
            <div {...stylex.props(grid.grid)}>
              <Cell side="left" name={m.part_abilities()}>
                <div {...stylex.props(styles.abilities)}>
                  {[58, 58].map((width, at) => (
                    <div key={at} {...stylex.props(styles.ability, waveAt(at))}>
                      <Bone w={20} h={20} />
                      <span>
                        <Words w={width} h={11} xstyle={styles.name} />
                        <Words w="72%" h={9} xstyle={styles.says} />
                      </span>
                      <Bone w={34} h={18} />
                    </div>
                  ))}
                </div>
              </Cell>
              <Cell side="right" name={m.processing_title()}>
                <div {...stylex.props(styles.card)}>
                  <div {...stylex.props(styles.head)}>
                    <Words w={84} h={11} />
                    <Words w={176} h={9} xstyle={styles.company} />
                  </div>
                  <div {...stylex.props(styles.facts)}>
                    <FactWaits names={[m.processing_region(), m.processing_model()]} />
                  </div>
                </div>
              </Cell>
              <Rule />
              <Cell side="left" name={m.use_title()}>
                <Figures
                  of={[
                    { what: m.use_people(), unit: '', many: undefined },
                    { what: m.use_asked(), unit: '', many: undefined },
                    { what: m.use_done(), unit: '', many: undefined },
                  ]}
                />
                <Days starts={undefined} days={undefined} />
              </Cell>
              <Cell side="right" name={m.budget_title()}>
                <Budget budget={undefined} stage="on" />
              </Cell>
              <Rule />
              <Cell side="left" name={m.view_agreement()}>
                <FactWaits names={[m.agreed_version(), m.agreed_at(), m.agreed_by()]} />
              </Cell>
              <Cell side="right" name={m.institution_title()}>
                <FactWaits
                  names={[m.field_legalName(), m.field_department(), m.field_contactShort()]}
                />
              </Cell>
            </div>
          </Outline>
        </FolioBody>
      </FolioSheet>
    </FolioPage>
  )
  // standing in for the page, it takes the room the page is going to
  return whole ? (
    <>
      <ScreenFill />
      {page}
    </>
  ) : (
    page
  )
}
