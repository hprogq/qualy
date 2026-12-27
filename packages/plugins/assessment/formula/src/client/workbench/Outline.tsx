import * as stylex from '@stylexjs/stylex'
import { AtWidth } from '@qualy/ui/at-width'
import { Skeleton } from '@qualy/ui/skeleton'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Frame, Work } from './Frame.tsx'

// A formula's editor before the formula is here, in the frame the formula
// comes in: the same rail, the same sheet, the panel as tall and the columns
// as wide as they were left.

const styles = stylex.create({
  rail: { display: 'flex', flexDirection: 'column', gap: 20, padding: '20px 24px' },
  head: {
    display: 'flex',
    boxSizing: 'border-box',
    height: 52,
    flexShrink: 0,
    alignItems: 'center',
    gap: 16,
    paddingInline: '28px 12px',
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.border,
  },
  spring: { flexGrow: 1 },
  code: { display: 'flex', flexDirection: 'column', gap: 11, padding: '18px 28px 18px 62px' },
  rows: { display: 'flex', flexDirection: 'column' },
  row: {
    display: 'flex',
    height: 38,
    alignItems: 'center',
    gap: 28,
    paddingInline: 28,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  try: { display: 'flex', flexDirection: 'column', gap: 26, padding: '28px 30px' },
  field: { display: 'flex', alignItems: 'center', justifyContent: 'space-between' },
  phone: { display: 'flex', flexGrow: 1, flexDirection: 'column', gap: 18 },
  phoneHead: {
    display: 'flex',
    flexDirection: 'column',
    gap: 18,
    paddingBlock: '18px 14px',
    paddingInline: layout.pageGutter,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.border,
  },
  line: { display: 'flex', alignItems: 'center', gap: 20 },
  body: { display: 'flex', flexDirection: 'column', gap: 11, paddingInline: layout.pageGutter },
})

/** an uneven run of code, because a stack of equal bars reads as a progress bar */
const CODE = ['38%', '64%', '52%', '71%', '44%', '58%', '30%', '66%', '48%']

const code = CODE.map((width, index) => (
  <Skeleton key={index} height={11} width={width} radius={4} />
))

export function Outline() {
  return (
    <>
      <AtWidth below={768}>
        <div aria-busy data-testid="formula-workbench-waiting" {...stylex.props(styles.phone)}>
          <div {...stylex.props(styles.phoneHead)}>
            <Skeleton height={16} width="48%" radius={5} />
            <div {...stylex.props(styles.line)}>
              {[44, 58, 52, 60].map((width, index) => (
                <Skeleton key={index} height={12} width={width} radius={4} />
              ))}
            </div>
          </div>
          <div {...stylex.props(styles.body)}>{code}</div>
        </div>
      </AtWidth>
      <AtWidth from={768}>
        <Frame
          testId="formula-workbench-waiting"
          pending
          rail={
            <div {...stylex.props(styles.rail)}>
              {['36%', '72%', '54%', '62%', '48%', '58%'].map((width, index) => (
                <Skeleton key={index} height={12} width={width} radius={4} />
              ))}
            </div>
          }
        >
          <Work
            head={
              <div {...stylex.props(styles.head)}>
                <Skeleton height={13} width={64} radius={4} />
                <span {...stylex.props(styles.spring)} />
                <Skeleton height={13} width={108} radius={4} />
                <Skeleton height={34} width={62} radius={8} />
              </div>
            }
            foot={
              <div {...stylex.props(styles.rows)}>
                {['30%', '44%', '36%', '40%', '33%'].map((width, index) => (
                  <div key={index} {...stylex.props(styles.row)}>
                    <Skeleton height={11} width={width} radius={4} />
                    <span {...stylex.props(styles.spring)} />
                    <Skeleton height={11} width={44} radius={4} />
                    <Skeleton height={11} width={44} radius={4} />
                  </div>
                ))}
              </div>
            }
            side={
              <div {...stylex.props(styles.try)}>
                {[0, 1, 2, 3, 4].map((index) => (
                  <div key={index} {...stylex.props(styles.field)}>
                    <Skeleton height={12} width="38%" radius={4} />
                    <Skeleton height={32} width={96} radius={8} />
                  </div>
                ))}
              </div>
            }
          >
            <div {...stylex.props(styles.code)}>{code}</div>
          </Work>
        </Frame>
      </AtWidth>
    </>
  )
}
