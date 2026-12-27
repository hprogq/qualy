import * as stylex from '@stylexjs/stylex'
import { CircleCheckIcon, DownloadIcon } from 'lucide-react'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { downloadFile, fileNameOf } from '@qualy/ui/download'
import { FolioLines, FolioPart, LineOf, ToldNote } from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useLoadFailure } from '@qualy/web-runtime'
import { csvOf } from '../take-away.ts'
import { importRefusal, issueText } from '../words.ts'
import type { Errand } from './use-import.ts'
import * as m from '#messages'

// What the file comes to: how many people and units it makes, the rows that
// keep it from being brought in, and the units that are not there yet.

const styles = stylex.create({
  room: { minHeight: 0, flexGrow: 1, overflowY: 'auto', overscrollBehavior: 'contain' },
  stale: { opacity: 0.55 },
  sums: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'repeat(4, minmax(0, 1fr))',
      [breakpoints.phone]: 'repeat(2, minmax(0, 1fr))',
    },
    margin: 0,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  sum: {
    paddingBlock: 14,
    paddingInline: { default: 28, [breakpoints.phone]: 18 },
    borderInlineEndWidth: { default: 1, ':last-child': 0 },
    borderInlineEndStyle: 'solid',
    borderInlineEndColor: tokens.divider,
  },
  sumName: { fontSize: 13, lineHeight: '19px', color: tokens.mutedForeground },
  sumMany: {
    margin: 0,
    fontSize: 20,
    lineHeight: '28px',
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
  },
  due: { color: tokens.warningForeground },
  at: {
    flexShrink: 0,
    width: 82,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  why: { minWidth: 0, flexGrow: 1, color: tokens.warningForeground },
  more: { margin: 0, marginBlockStart: 10, fontSize: 13, color: tokens.mutedForeground },
  noted: { padding: 22 },
  clean: { display: 'inline-flex', alignItems: 'center', gap: 8 },
  glyph: { width: 16, height: 16, color: tokens.success },
})

export function CheckHalf({ errand }: { errand: Errand }) {
  const failures = useLoadFailure()
  const number = useTerm(authTerms.businessNumber)
  const { ready, check, uploaded, options } = errand
  if (!ready) return <Nothing small title={m.win_notYet()} says={m.win_notYetSays({ number })} />
  const refused = check.isError ? importRefusal(check.error, options, number) : null
  if (refused !== null) {
    return (
      <div {...stylex.props(styles.noted)}>
        <ToldNote due data-testid="import-refused">
          {refused}
        </ToldNote>
      </div>
    )
  }
  const found = check.data
  if (found === undefined) {
    return (
      <AsyncSection
        pending={check.isPending}
        error={check.isError ? failures.of(check.error) : null}
        retrying={check.isFetching}
        loadingLabel={m.win_checking()}
        retryLabel={commonMessages.action_retry()}
        onRetry={() => void check.refetch()}
      >
        {null}
      </AsyncSection>
    )
  }
  const issues = found.issues.filter(({ severity }) => severity === 'error')
  const where = (rowNo: number | null) =>
    rowNo === null ? m.issue_file() : m.issue_row({ row: rowNo })
  const sums = [
    { name: m.win_create(), many: found.users.create },
    { name: m.win_existing(), many: found.users.existing },
    { name: m.win_units(), many: found.nodes.created },
    { name: m.win_errors(), many: found.users.errors, due: found.users.errors > 0 },
  ]
  return (
    <div
      data-testid="import-check"
      data-errors={found.users.errors}
      aria-busy={check.isFetching}
      {...stylex.props(styles.room, check.isPlaceholderData && styles.stale)}
    >
      <dl {...stylex.props(styles.sums)}>
        {sums.map(({ name, many, due }) => (
          <div key={name} {...stylex.props(styles.sum)}>
            <dt {...stylex.props(styles.sumName)}>{name}</dt>
            <dd {...stylex.props(styles.sumMany, due === true && styles.due)}>
              {m.many({ count: many })}
            </dd>
          </div>
        ))}
      </dl>
      {issues.length === 0 ? (
        <FolioPart>
          <span {...stylex.props(styles.clean)}>
            <CircleCheckIcon aria-hidden {...stylex.props(styles.glyph)} />
            {m.win_clean()}
          </span>
        </FolioPart>
      ) : (
        <FolioPart
          name={m.win_issues()}
          tools={
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                downloadFile({
                  filename: fileNameOf([uploaded?.filename ?? '', m.win_issues()], '.csv'),
                  // the mark tells a spreadsheet the letters are not its own country's
                  content: `\uFEFF${csvOf([
                    [m.record_columnRow(), m.win_issues()],
                    ...issues.map((issue) => [where(issue.rowNo), issueText(issue, number)]),
                  ])}`,
                  type: 'text/csv;charset=utf-8',
                })
              }
            >
              <DownloadIcon aria-hidden />
              {m.win_issuesTake()}
            </Button>
          }
          data-testid="import-issues"
        >
          <FolioLines>
            {issues.map((issue, at) => (
              <LineOf key={at}>
                <span {...stylex.props(styles.at)}>{where(issue.rowNo)}</span>
                <span {...stylex.props(styles.why)}>{issueText(issue, number)}</span>
              </LineOf>
            ))}
          </FolioLines>
          {found.users.errors > issues.length && (
            <p {...stylex.props(styles.more)}>
              {m.win_issuesMore({ count: found.users.errors - issues.length })}
            </p>
          )}
        </FolioPart>
      )}
      {found.createdNodes.length > 0 && (
        <FolioPart last name={m.win_newUnits()} data-testid="import-new-units">
          <FolioLines>
            {found.createdNodes.map((path) => (
              <LineOf key={path}>{path}</LineOf>
            ))}
          </FolioLines>
          {found.nodes.created > found.createdNodes.length && (
            <p {...stylex.props(styles.more)}>
              {m.win_unitsMore({ count: found.nodes.created - found.createdNodes.length })}
            </p>
          )}
        </FolioPart>
      )}
    </div>
  )
}
