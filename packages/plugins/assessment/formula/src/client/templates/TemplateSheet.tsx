import * as stylex from '@stylexjs/stylex'
import { useState } from 'react'
import { Button } from '@qualy/ui/button'
import { FolioHead } from '@qualy/ui/folio'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { useLocale } from '@qualy/web-i18n'
import { LoadFailure, usePageNavigate } from '@qualy/web-runtime'
import type { FormulaTemplate } from '../../api.ts'
import { CopyTemplateDialog } from './CopyTemplateDialog.tsx'
import { useShortWhen } from '../words/when-words.ts'
import { lineStyles as l } from '../list/line-styles.ts'
import { CodeHalf, Halves, Waiting } from '../list/parts.tsx'
import { PanelHead } from '../workbench/PanelHead.tsx'
import { templateSides, type TemplateSide } from './template-sides.ts'
import { TemplateTab } from './TemplateTab.tsx'
import { useTemplate } from './use-template.ts'
import * as m from '#messages'

// A formula somebody else offers, to be read before anything is made of it:
// the same sheet one's own formulas have, with one thing to do, which is to
// start one's own from it.

const styles = stylex.create({
  about: {
    display: { default: 'inline-flex', [breakpoints.phone]: 'none' },
    minWidth: 0,
    alignItems: 'baseline',
    gap: 16,
  },
  fact: { flexShrink: 0 },
})

export function TemplateSheet({
  versionId,
  listed,
  onVersion,
}: {
  readonly versionId: string
  /** as the contents have it, which is there before the rest */
  readonly listed: FormulaTemplate | undefined
  readonly onVersion: (versionId: string) => void
}) {
  const locale = useLocale()
  const when = useShortWhen()
  const navigate = usePageNavigate()
  const { read, template, client, absent, arriving } = useTemplate(versionId)
  const [side, setSide] = useState<TemplateSide>('parameters')
  const [copying, setCopying] = useState(false)
  if (absent !== null) {
    return (
      <LoadFailure
        failure={absent}
        back={{ page: 'assessment-formula/templates', label: m.templates_goneBack() }}
        onRetry={() => void read.refetch()}
        retrying={read.isFetching}
      />
    )
  }
  const shown = template ?? listed
  return (
    <>
      <FolioHead
        ruled
        page={m.templates_title()}
        title={shown?.functionName ?? ''}
        note={
          shown === undefined ? null : (
            <span {...stylex.props(styles.about)}>
              <span {...stylex.props(styles.fact)}>{shown.authorName}</span>
              <span {...stylex.props(styles.fact)}>
                {m.templates_version({
                  release: shown.releaseName,
                  when: when(shown.publishedAt, locale),
                })}
              </span>
              <span title={shown.description ?? undefined} {...stylex.props(l.cut)}>
                {shown.description}
              </span>
            </span>
          )
        }
        contentsLabel={m.templates_title()}
        tools={
          <Button
            data-testid="template-copy"
            disabled={template === undefined || arriving}
            onClick={() => setCopying(true)}
          >
            {m.templates_copy()}
          </Button>
        }
      />
      <Halves
        code={<CodeHalf source={template?.source} client={client} testId="template-source" />}
      >
        {template === undefined ? (
          <Waiting />
        ) : (
          <>
            <PanelHead<TemplateSide>
              label={m.list_about()}
              on={side}
              onTab={setSide}
              xstyle={l.tabs}
              tabs={templateSides(template)}
            />
            <TemplateTab side={side} template={template} onVersion={onVersion} />
          </>
        )}
      </Halves>
      {template !== undefined && (
        <CopyTemplateDialog
          open={copying}
          template={template}
          onClose={() => setCopying(false)}
          onCopied={(functionId) =>
            navigate('assessment-formula/editor', { params: { functionId } })
          }
        />
      )}
    </>
  )
}
