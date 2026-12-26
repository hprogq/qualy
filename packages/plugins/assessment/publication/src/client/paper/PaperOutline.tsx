'use client'

import * as stylex from '@stylexjs/stylex'
import { state_loading } from '@qualy/web-i18n/messages'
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
    paddingBlock: { default: '22px 20px', [breakpoints.phone]: '14px 18px' },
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
    gap: 18,
  },
  lie: { display: 'flex', height: 22, alignItems: 'center', gap: 16 },
  pieces: { minWidth: 0, flexGrow: 1 },
  parts: {
    display: 'grid',
    gridTemplateColumns: { default: 'repeat(3, minmax(0, 1fr))', [breakpoints.phone]: '1fr' },
    columnGap: 52,
    rowGap: 26,
    paddingBlock: 22,
    paddingInline: { default: 36, [breakpoints.phone]: 16 },
  },
  part: { display: 'flex', flexDirection: 'column' },
  line: { display: 'flex', height: 34, alignItems: 'center', gap: 14 },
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
        <OutlineRing size={182} thick={26} />
        <div {...stylex.props(styles.lies)}>
          <Bone w={164} h={15} />
          {[0, 1, 2, 3].map((row) => (
            <Wave key={row} at={row} xstyle={styles.lie}>
              <Bone w={64} />
              <Bone w={38} />
              <span {...stylex.props(styles.pieces)}>
                <OutlineStrip legend={0} pieces={44} />
              </span>
            </Wave>
          ))}
        </div>
      </div>
      <div {...stylex.props(styles.parts)}>
        {[0, 1, 2].map((part) => (
          <Wave key={part} at={part + 2} xstyle={styles.part}>
            {[0, 1, 2, 3, 4, 5].map((row) => (
              <div key={row} {...stylex.props(styles.line)}>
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
