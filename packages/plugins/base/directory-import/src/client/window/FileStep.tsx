import * as stylex from '@stylexjs/stylex'
import { FileSpreadsheetIcon } from 'lucide-react'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { Dropzone } from '@qualy/ui/dropzone'
import { Spinner } from '@qualy/ui/spinner'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Errand } from './use-import.ts'
import * as m from '#messages'

// Before there is a file: where it is handed over, and what it has to be.

const XLSX = {
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
}

const styles = stylex.create({
  step: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexDirection: 'column',
    gap: 24,
    overflowY: 'auto',
    paddingBlock: { default: 26, [breakpoints.phone]: 16 },
    paddingInline: { default: 26, [breakpoints.phone]: layout.pageGutter },
  },
  drop: { minHeight: { default: 220, [breakpoints.phone]: 160 } },
  words: {
    display: 'flex',
    alignItems: 'center',
    gap: 9,
    fontSize: 15,
    fontWeight: 500,
    color: tokens.foreground,
  },
  glyph: { width: 18, height: 18 },
  name: { margin: 0, fontSize: 14, lineHeight: '22px', fontWeight: 600 },
  rules: {
    display: 'flex',
    flexDirection: 'column',
    gap: 6,
    margin: 0,
    marginBlockStart: 8,
    paddingInlineStart: 18,
    listStyleType: 'disc',
    fontSize: 14,
    lineHeight: '22px',
    color: tokens.surfaceMutedForeground,
  },
})

export function FileStep({ errand }: { errand: Errand }) {
  const number = useTerm(authTerms.businessNumber)
  return (
    <div {...stylex.props(styles.step)}>
      <Dropzone
        accept={XLSX}
        multiple={false}
        maxFiles={1}
        disabled={errand.uploading}
        xstyle={styles.drop}
        onFiles={([file]) => file !== undefined && errand.upload(file)}
      >
        <span {...stylex.props(styles.words)}>
          {errand.uploading ? (
            <Spinner />
          ) : (
            <FileSpreadsheetIcon aria-hidden {...stylex.props(styles.glyph)} />
          )}
          {errand.uploading ? m.upload_uploading() : m.win_choose()}
        </span>
        <span>{m.win_limits()}</span>
      </Dropzone>
      <div data-testid="import-rules">
        <h3 {...stylex.props(styles.name)}>{m.win_rules()}</h3>
        <ul {...stylex.props(styles.rules)}>
          <li>{m.win_rulePeople({ number })}</li>
          <li>{m.win_ruleUnits()}</li>
          <li>{m.win_ruleHeader()}</li>
          <li>{m.win_ruleKnown({ number })}</li>
          <li>{m.win_ruleOnce()}</li>
        </ul>
      </div>
    </div>
  )
}
