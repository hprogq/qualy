import * as stylex from '@stylexjs/stylex'
import { FileSpreadsheetIcon } from 'lucide-react'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { Dropzone } from '@qualy/ui/dropzone'
import { Spinner } from '@qualy/ui/spinner'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import { wizardStyles } from './styles.ts'
import type { ImportErrand } from './use-import.ts'

const styles = stylex.create({
  // ---- step 1: the file ------------------------------------------------
  prep: {
    display: 'grid',
    flexShrink: 0,
    alignItems: 'start',
    gap: 16,
    gridTemplateColumns: {
      default: 'minmax(0, 1fr) minmax(0, 1.15fr)',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
  },
  rule: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: 8,
    fontSize: 12.5,
    lineHeight: 1.55,
    color: tokens.surfaceMutedForeground,
  },
  ruleNo: { flexShrink: 0, color: tokens.mutedForeground, fontVariantNumeric: 'tabular-nums' },
  /** the way in, given whatever room the rules above it left */
  dropSeat: { minHeight: '9rem', flexGrow: 1 },
  dropWords: { display: 'flex', alignItems: 'center', gap: 8 },
})

const XLSX = {
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
}

/** what to bring, and where it is handed over */
export function FileStep({ errand, phone }: { errand: ImportErrand; phone: boolean }) {
  const businessNo = useTerm(authTerms.businessNumber)
  return (
    <div {...stylex.props(wizardStyles.fills, wizardStyles.stack)}>
      {/* what to bring, before it is asked for: a reader handed a drop
                target and nothing else finds out what the file should have
                looked like from the errors of the one they guessed at */}
      <div {...stylex.props(styles.prep)} data-testid="import-prep">
        <div {...stylex.props(wizardStyles.card, wizardStyles.cardPad)}>
          <span {...stylex.props(wizardStyles.cardTitle)}>{m.prep_title()}</span>
          {[
            m.prep_people({ businessNo }),
            m.prep_units(),
            m.prep_header(),
            m.prep_existing({ businessNo }),
          ].map((line, index) => (
            <span key={line} {...stylex.props(styles.rule)}>
              <span {...stylex.props(styles.ruleNo)}>{index + 1}</span>
              <span>{line}</span>
            </span>
          ))}
        </div>
        {/* A sample to copy is a pointer's aid: nobody builds a
                  spreadsheet on a handset, so narrow it is the four rules and
                  the file picker, and the columns are named in rule one. */}
        {!phone && (
          <div {...stylex.props(wizardStyles.sample)} aria-hidden>
            <table {...stylex.props(wizardStyles.table)}>
              <thead>
                <tr>
                  {[businessNo, m.mapping_displayName(), ...m.prep_sampleUnits().split('|')].map(
                    (head) => (
                      <th key={head} {...stylex.props(wizardStyles.th)}>
                        {head}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {m
                  .prep_sampleRows()
                  .split(';')
                  .map((line) => (
                    <tr key={line}>
                      {line.split('|').map((cell, index) => (
                        <td key={index} {...stylex.props(wizardStyles.td)}>
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <Dropzone
        accept={XLSX}
        multiple={false}
        maxFiles={1}
        disabled={errand.uploading}
        xstyle={styles.dropSeat}
        onFiles={(files) => {
          const file = files[0]
          if (file !== undefined) errand.upload(file)
        }}
      >
        <span {...stylex.props(styles.dropWords)}>
          {errand.uploading ? <Spinner /> : <FileSpreadsheetIcon aria-hidden />}
          {(errand.uploading ? m.upload_uploading : m.upload_choose)()}
        </span>
        <span {...stylex.props(wizardStyles.quiet)}>{m.upload_rule()}</span>
      </Dropzone>
    </div>
  )
}
