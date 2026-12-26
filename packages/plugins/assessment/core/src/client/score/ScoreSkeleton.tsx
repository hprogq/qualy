'use client'

import * as stylex from '@stylexjs/stylex'
import { state_loading } from '@qualy/web-i18n/messages'
import { ScreenFill } from '@qualy/web-runtime'
import { AtWidth } from '@qualy/ui/at-width'
import { Folio, FolioBody, FolioSheet } from '@qualy/ui/folio'
import { Bone, Outline, Wave } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'

// The result before it has been read: the total over the groups it is made
// of, the statement line by line, and how the total moved beside it.

const styles = stylex.create({
  room: { width: '100%', maxWidth: 1240, marginInline: 'auto' },
  whole: { flexBasis: '0%' },
  sheet: {
    display: 'flex',
    flexDirection: 'column',
    paddingBlockStart: { default: 26, [breakpoints.phone]: 16 },
    paddingInline: { default: 40, [breakpoints.phone]: layout.pageGutter },
  },
  title: {
    margin: 0,
    fontSize: 22,
    lineHeight: '36px',
    fontWeight: 600,
    letterSpacing: '-0.015em',
  },
  total: { display: 'flex', alignItems: 'end', gap: 12, paddingBlock: '14px 14px' },
  totalWord: { fontSize: 15, lineHeight: '22px', color: tokens.mutedForeground },
  bars: { display: 'flex', gap: 5 },
  bar: { height: 14, borderRadius: 3, backgroundColor: marks.ahead },
  long: { flexGrow: 7 },
  short: { flexGrow: 2 },
  under: { display: 'flex', gap: 5, paddingBlock: '10px 28px' },
  words: { display: 'flex', flexDirection: 'column', gap: 7 },
  group: {
    display: 'flex',
    flexDirection: 'column',
    paddingBlock: 14,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  row: { display: 'flex', height: 38, alignItems: 'center', gap: 16 },
  deep: { paddingInlineStart: 20 },
  beside: {
    display: 'flex',
    width: 340,
    flexShrink: 0,
    flexDirection: 'column',
    boxSizing: 'border-box',
    marginInlineEnd: 16,
    paddingBlockStart: 38,
    paddingInlineStart: 34,
  },
  besideTitle: { margin: 0, fontSize: 15, lineHeight: '22px', fontWeight: 600 },
  steps: {
    display: 'flex',
    height: 96,
    alignItems: 'end',
    marginBlock: '18px 26px',
  },
  step: { flexGrow: 1, backgroundColor: marks.ahead },
  stepTall: (height: string) => ({ height }),
  move: { display: 'flex', height: 62, alignItems: 'center', gap: 12 },
})

/** how the total moved: a step to each change of it, and the changes under them */
export function MovesOutline() {
  return (
    <>
      <div {...stylex.props(styles.steps)}>
        {['12%', '44%', '56%', '62%', '88%', '80%'].map((tall) => (
          <span key={tall} {...stylex.props(styles.step, styles.stepTall(tall))} />
        ))}
      </div>
      {[0, 1, 2, 3, 4].map((row) => (
        <Wave key={row} at={row} xstyle={styles.move}>
          <span {...stylex.props(styles.words)}>
            <Bone w={[188, 152, 170, 128, 176][row]!} />
            <Bone w={96} h={10} />
          </span>
          <Bone w={38} end />
        </Wave>
      ))}
    </>
  )
}

export function ScoreSkeleton({ quiet = false }: { quiet?: boolean }) {
  return (
    <Outline {...(quiet ? {} : { label: state_loading() })} xstyle={styles.whole}>
      {!quiet && <ScreenFill from="tablet" />}
      <Folio xstyle={styles.room}>
        <FolioSheet alone>
          <FolioBody>
            <div data-testid="score-skeleton" {...stylex.props(styles.sheet)}>
              <h1 {...stylex.props(styles.title)}>{m.result_tab()}</h1>
              <div {...stylex.props(styles.total)}>
                <span {...stylex.props(styles.totalWord)}>{m.result_grandTotal()}</span>
                <Bone w={84} h={26} />
              </div>
              <div {...stylex.props(styles.bars)}>
                <span {...stylex.props(styles.bar, styles.long)} />
                <span {...stylex.props(styles.bar, styles.short)} />
              </div>
              <div {...stylex.props(styles.under)}>
                {[styles.long, styles.short].map((share, at) => (
                  <span key={at} {...stylex.props(styles.words, share)}>
                    <Bone w={58} h={11} />
                    <Bone w={78} h={11} />
                  </span>
                ))}
              </div>
              {[1, 3, 2].map((many, group) => (
                <Wave key={group} at={group * 2} xstyle={styles.group}>
                  <div {...stylex.props(styles.row)}>
                    <Bone w={72} h={14} />
                    <Bone w={86} h={8} end />
                    <Bone w={92} h={14} />
                  </div>
                  {Array.from({ length: many }, (_, row) => (
                    <div key={row} {...stylex.props(styles.row, styles.deep)}>
                      <Bone w={`${String(18 + ((row * 5 + group * 3) % 4) * 6)}%`} />
                      <Bone w={38} end />
                    </div>
                  ))}
                </Wave>
              ))}
            </div>
          </FolioBody>
        </FolioSheet>
        <AtWidth from={1200}>
          <div {...stylex.props(styles.beside)}>
            <h2 {...stylex.props(styles.besideTitle)}>{m.score_moves()}</h2>
            <MovesOutline />
          </div>
        </AtWidth>
      </Folio>
    </Outline>
  )
}
