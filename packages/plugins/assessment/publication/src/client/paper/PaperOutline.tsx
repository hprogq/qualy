'use client'

import * as stylex from '@stylexjs/stylex'
import { state_loading } from '@qualy/web-i18n/messages'
import { ScreenFill } from '@qualy/web-runtime'
import { AtWidth } from '@qualy/ui/at-width'
import { Folio, FolioBody, FolioSheet } from '@qualy/ui/folio'
import { Bone, Outline, OutlineRing, OutlineStrip, Wave } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'

// What was published, before it is here: its name and what it says, somebody's
// own place with how everybody lies, and the parts it is made of.

const styles = stylex.create({
  whole: { flexBasis: '0%' },
  head: {
    display: 'flex',
    flexDirection: 'column',
    gap: 14,
    paddingBlock: { default: '8px 20px', [breakpoints.phone]: '14px 18px' },
    paddingInline: { default: 36, [breakpoints.phone]: 16 },
  },
  row: { display: 'flex', minHeight: 36, flexWrap: 'wrap', alignItems: 'center', gap: 16 },
  band: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: { default: 'flex-start', [breakpoints.phone]: 'center' },
    columnGap: 44,
    rowGap: 24,
    paddingBlock: 26,
    paddingInline: { default: 36, [breakpoints.phone]: 16 },
    backgroundColor: { default: tokens.surfaceInset, [breakpoints.phone]: 'transparent' },
  },
  lies: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexBasis: { default: 420, [breakpoints.phone]: '100%' },
    flexDirection: 'column',
  },
  who: { display: 'flex', height: 30, alignItems: 'center' },
  names: { display: 'flex', height: 22, alignItems: 'center', justifyContent: 'flex-end', gap: 30 },
  lie: { display: 'flex', height: 37, alignItems: 'center', gap: 16 },
  // on a phone every strip has its words over it
  lieHand: { height: 55 },
  lieWords: { display: 'flex', height: 26, alignItems: 'center', gap: 22 },
  toEnd: { marginInlineStart: 'auto' },
  pieces: { minWidth: 0, flexGrow: 1 },
  heading: {
    display: 'flex',
    height: 40,
    alignItems: 'flex-end',
    paddingInline: { default: 36, [breakpoints.phone]: 16 },
    fontSize: 15,
    lineHeight: '24px',
    fontWeight: 600,
  },
  parts: {
    display: 'grid',
    gridTemplateColumns: { default: 'repeat(3, minmax(0, 1fr))', [breakpoints.phone]: '1fr' },
    columnGap: 52,
    rowGap: 26,
    paddingBlock: '8px 22px',
    paddingInline: { default: 36, [breakpoints.phone]: 16 },
  },
  part: { display: 'flex', flexDirection: 'column' },
  line: { display: 'flex', height: 34, alignItems: 'center', gap: 14 },
  lineFirst: { height: 44 },
})

/** what is on the paper, for a page that has the paper already */
export function PaperParts() {
  return (
    <>
      <div {...stylex.props(styles.head)}>
        <div {...stylex.props(styles.row)}>
          <Bone w={118} h={24} />
          <Bone w={58} h={20} />
          <Bone w={196} h={11} />
        </div>
        <Bone w="min(330px, 80%)" h={12} />
        <Bone w="min(280px, 64%)" h={12} />
      </div>
      <div {...stylex.props(styles.band)}>
        <AtWidth from={768}>
          <OutlineRing size={188} thick={26} />
        </AtWidth>
        <AtWidth below={768}>
          <OutlineRing size={164} thick={24} />
        </AtWidth>
        <div {...stylex.props(styles.lies)}>
          <AtWidth from={768}>
            <div {...stylex.props(styles.who)}>
              <Bone w={164} h={15} />
            </div>
            <div {...stylex.props(styles.names)}>
              <Bone w={36} h={10} />
              <Bone w={28} h={10} />
            </div>
            {[0, 1, 2, 3].map((row) => (
              <Wave key={row} at={row} xstyle={styles.lie}>
                <Bone w={64} />
                <Bone w={38} />
                <span {...stylex.props(styles.pieces)}>
                  <OutlineStrip legend={0} pieces={44} />
                </span>
              </Wave>
            ))}
          </AtWidth>
          <AtWidth below={768}>
            {[0, 1, 2, 3].map((row) => (
              <Wave key={row} at={row} xstyle={styles.lieHand}>
                <div {...stylex.props(styles.lieWords)}>
                  <Bone w={[30, 82, 56, 56][row]!} />
                  <span {...stylex.props(styles.lieWords, styles.toEnd)}>
                    <Bone w={44} />
                    <Bone w={62} h={11} />
                  </span>
                </div>
                <OutlineStrip legend={0} pieces={44} />
              </Wave>
            ))}
          </AtWidth>
        </div>
      </div>
      <div {...stylex.props(styles.heading)}>{m.tab_parts()}</div>
      <div {...stylex.props(styles.parts)}>
        {[0, 1, 2].map((part) => (
          <Wave key={part} at={part + 2} xstyle={styles.part}>
            {[0, 1, 2, 3, 4, 5].map((row) => (
              <div key={row} {...stylex.props(styles.line, row === 0 && styles.lineFirst)}>
                <Bone
                  w={`${String(row === 0 ? 34 : 28 + ((row * 5 + part * 3) % 5) * 6)}%`}
                  h={row === 0 ? 15 : 12}
                />
                <Bone w={row === 0 ? 72 : 34} h={row === 0 ? 15 : 12} end />
              </div>
            ))}
          </Wave>
        ))}
      </div>
    </>
  )
}

export function PaperOutline() {
  return (
    <Outline label={state_loading()} xstyle={styles.whole}>
      <ScreenFill from="tablet" />
      <Folio>
        <FolioSheet alone label={m.page_title()}>
          <FolioBody>
            <PaperParts />
          </FolioBody>
        </FolioSheet>
      </Folio>
    </Outline>
  )
}
