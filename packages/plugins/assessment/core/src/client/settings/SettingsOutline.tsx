'use client'

import * as stylex from '@stylexjs/stylex'
import { Bone, OutlineForm } from '@qualy/ui/outline'
import { FolioOutline, HandBlock, HandHead } from '../outline/FolioOutline.tsx'
import { sectionTitle, SECTIONS } from './sections.ts'
import * as m from '#messages'

// The settings of a round before they are here: the parts there are, whose
// names are known, and the fields of the first of them.

const styles = stylex.create({
  fields: { paddingBlock: 24, paddingInline: 28, maxWidth: 640 },
  list: { display: 'flex', flexDirection: 'column' },
  row: { display: 'flex', height: 52, alignItems: 'center', fontSize: 15 },
})

export function SettingsOutline() {
  return (
    <FolioOutline
      page={m.settings_tab()}
      contents={m.settings_tab()}
      lines={SECTIONS.map((_, at) => ({
        w: [56, 56, 70, 56, 56, 56][at % 6]!,
        figure: at % 2 === 1,
      }))}
      title={sectionTitle('basics')}
      hand={
        <HandHead name={m.settings_tab()}>
          <HandBlock>
            <div {...stylex.props(styles.list)}>
              {SECTIONS.map((section) => (
                <span key={section} {...stylex.props(styles.row)}>
                  {sectionTitle(section)}
                  <Bone w={28} end />
                </span>
              ))}
            </div>
          </HandBlock>
        </HandHead>
      }
    >
      <div {...stylex.props(styles.fields)}>
        <OutlineForm rows={4} />
      </div>
    </FolioOutline>
  )
}
