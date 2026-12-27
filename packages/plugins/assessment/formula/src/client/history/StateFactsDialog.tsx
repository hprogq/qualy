import * as stylex from '@stylexjs/stylex'
import { FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { toast } from '@qualy/ui/toast'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { formatDateTime, useLocale } from '@qualy/web-i18n'
import { CopyIcon } from 'lucide-react'
import type { FormulaRevisionDetail, FormulaVersionDetail } from '../../api.ts'
import { formulaLanguage } from '../language/index.ts'
import { IconKey } from '../workbench/IconKey.tsx'
import { workbenchStyles as w } from '../workbench/workbench-styles.ts'
import * as m from '#messages'

// Everything there is to know of one state beside what is written in it: when
// and by whom, and for a publication what it was compiled to and with.

export type StateFacts =
  | { readonly kind: 'release'; readonly version: FormulaVersionDetail }
  | { readonly kind: 'revision'; readonly revision: FormulaRevisionDetail }

const styles = stylex.create({
  facts: {
    display: 'grid',
    gridTemplateColumns: 'max-content minmax(0, 1fr)',
    columnGap: 20,
    rowGap: 10,
    margin: 0,
    fontSize: 14,
    lineHeight: '22px',
  },
  label: { color: tokens.mutedForeground },
  value: { minWidth: 0, margin: 0, overflowWrap: 'anywhere', whiteSpace: 'pre-line' },
  hash: { display: 'flex', alignItems: 'center', gap: 4 },
  digits: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
  },
})

type Fact = readonly [label: string, value: string | null | undefined, hash?: 'hash']

const byWhom = (when: string, who: string | null | undefined): string =>
  who === null || who === undefined ? when : `${when}\n${who}`

export function StateFactsDialog({
  open,
  facts,
  onClose,
}: {
  readonly open: boolean
  readonly facts: StateFacts | null
  readonly onClose: () => void
}) {
  const locale = useLocale()
  const whole = (at: string) => formatDateTime(new Date(at), locale, 'year-month-day-clock')
  const rows = ((): readonly Fact[] => {
    if (facts === null) return []
    if (facts.kind === 'revision') {
      const { revision } = facts
      return [
        [m.revision_savedAt(), whole(revision.savedAt)],
        [m.revision_savedBy(), revision.savedByName ?? m.templates_authorUnknown()],
        [m.fact_revision(), String(revision.revisionNo)],
      ]
    }
    const { version } = facts
    return [
      [m.publish_name(), version.releaseName],
      [m.publish_notes(), version.releaseNotes],
      [m.release_ordinalLabel(), m.history_releaseOrdinal({ number: version.versionNo })],
      [m.templates_publishedColumn(), whole(version.publishedAt)],
      [m.release_publisher(), version.publishedByName ?? m.templates_authorUnknown()],
      [
        m.release_infoUpdated(),
        version.metadataUpdatedAt === null
          ? null
          : byWhom(whole(version.metadataUpdatedAt), version.metadataUpdatedByName),
      ],
      [m.release_envLanguage(), formulaLanguage(version.language)?.name ?? version.language],
      ...Object.entries(version.toolchain).map(([tool, at]): Fact => [tool, at]),
      [m.release_envContent(), version.contentSha256, 'hash'],
      [m.release_envProgram(), version.programSha256, 'hash'],
    ]
  })()
  const copy = (text: string) => {
    void navigator.clipboard
      ?.writeText(text)
      .then(() => toast.success(m.release_copied()))
      .catch(() => toast.error(m.release_copyFailed()))
  }
  return (
    <FormDialog
      open={open}
      title={facts?.kind === 'revision' ? m.state_factsSave() : m.state_facts()}
      onClose={onClose}
      restfulFocus
      footer={
        <Button variant="outline" onClick={onClose}>
          {m.common_close()}
        </Button>
      }
    >
      <dl data-testid="formula-state-facts" {...stylex.props(styles.facts)}>
        {rows.flatMap(([label, value, hash]) =>
          value === null || value === undefined || value === ''
            ? []
            : [
                <dt key={`${label}/label`} {...stylex.props(styles.label)}>
                  {label}
                </dt>,
                <dd key={label} {...stylex.props(styles.value, hash === 'hash' && styles.hash)}>
                  {hash === 'hash' ? (
                    <>
                      <span title={value} {...stylex.props(w.code, styles.digits)}>
                        {value}
                      </span>
                      <IconKey label={m.release_copyValue()} onClick={() => copy(value)}>
                        <CopyIcon size={14} aria-hidden />
                      </IconKey>
                    </>
                  ) : (
                    value
                  )}
                </dd>,
              ],
        )}
      </dl>
    </FormDialog>
  )
}
