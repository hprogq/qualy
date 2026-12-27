'use client'

import * as stylex from '@stylexjs/stylex'
import { state_loading } from '@qualy/web-i18n/messages'
import { ScreenFill } from '@qualy/web-runtime'
import { AtWidth } from '@qualy/ui/at-width'
import { Folio, FolioBody, FolioSheet } from '@qualy/ui/folio'
import { Bone, Outline, Wave } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { OutlineWays } from '../outline/FolioOutline.tsx'
import { KnownUntil } from '../times/KnownUntil.tsx'
import { page } from './page.styles.ts'
import * as m from '#messages'

// The result before it has been read: the total over the groups it is made
// of, the statement line by line, and how the total moved beside it.

const styles = stylex.create({
  whole: { flexBasis: '0%' },
  sheet: {
    display: 'flex',
    flexDirection: 'column',
  },
  title: {
    margin: 0,
    fontSize: 22,
    lineHeight: { default: '36px', [breakpoints.phone]: '30px' },
    fontWeight: 600,
    letterSpacing: '-0.015em',
  },
  // the name, until when a result can be appealed, and at the end when it was
  // worked out: under them on a phone (ScoreHead.tsx)
  top: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 14 },
  tail: {
    display: 'flex',
    height: 32,
    flexGrow: 1,
    flexBasis: { default: 'auto', [breakpoints.phone]: '100%' },
    alignItems: 'center',
    justifyContent: { default: 'flex-end', [breakpoints.phone]: 'flex-start' },
  },
  faces: { maxWidth: 360, marginBlockStart: 16 },
  sum: {
    display: 'grid',
    gridTemplateColumns: { default: 'auto minmax(0, 1fr)', [breakpoints.phone]: 'minmax(0, 1fr)' },
    columnGap: 44,
    rowGap: 16,
    marginBlockStart: { default: 14, [breakpoints.phone]: 12 },
  },
  total: { display: 'flex', height: 44, alignItems: 'center' },
  totalWord: {
    display: 'block',
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
  bars: { display: 'flex', gap: 10 },
  // a name, a strip and a sum, each in a line as high as the words that come
  part: { display: 'flex', minWidth: 0, flexDirection: 'column' },
  word: { display: 'flex', height: 20, alignItems: 'center' },
  bar: { height: 12, marginBlock: '4px 5px', borderRadius: 2, backgroundColor: marks.ahead },
  long: { flexGrow: 7 },
  short: { flexGrow: 2 },
  words: { display: 'flex', flexDirection: 'column', gap: 7 },
  group: {
    display: 'flex',
    flexDirection: 'column',
    paddingBlock: 14,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  row: { display: 'flex', height: 42, alignItems: 'center', gap: 16 },
  deep: { paddingInlineStart: 22 },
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
      <Folio xstyle={page.ground}>
        <FolioSheet xstyle={page.sheet}>
          <div {...stylex.props(page.head)}>
            <div {...stylex.props(page.measure)}>
              <div {...stylex.props(styles.top)}>
                <h1 {...stylex.props(styles.title)}>{m.result_tab()}</h1>
                <KnownUntil code="assessment.entry.appeal" running />
                <span {...stylex.props(styles.tail)}>
                  <Bone w={168} h={11} />
                </span>
              </div>
              <div {...stylex.props(styles.sum)}>
                <div>
                  <span {...stylex.props(styles.totalWord)}>{m.result_grandTotal()}</span>
                  <div {...stylex.props(styles.total)}>
                    <Bone w={148} h={30} />
                  </div>
                </div>
                <div {...stylex.props(styles.bars)}>
                  {[styles.short, styles.long, styles.short].map((share, at) => (
                    <span key={at} {...stylex.props(styles.part, share)}>
                      <span {...stylex.props(styles.word)}>
                        <Bone w={58} h={11} />
                      </span>
                      <span {...stylex.props(styles.bar)} />
                      <span {...stylex.props(styles.word)}>
                        <Bone w={38} h={11} />
                      </span>
                    </span>
                  ))}
                </div>
              </div>
              <AtWidth below={1200}>
                <div {...stylex.props(styles.faces)}>
                  <OutlineWays names={[m.score_statement(), m.score_moves()]} chosen={0} />
                </div>
              </AtWidth>
            </div>
          </div>
          <FolioBody xstyle={page.body}>
            <div data-testid="score-skeleton" {...stylex.props(styles.sheet, page.measure)}>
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
          <div {...stylex.props(page.beside)}>
            <h2 {...stylex.props(page.heading)}>{m.score_moves()}</h2>
            <MovesOutline />
          </div>
        </AtWidth>
      </Folio>
    </Outline>
  )
}
