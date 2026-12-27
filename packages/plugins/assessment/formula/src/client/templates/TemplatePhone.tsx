import * as stylex from '@stylexjs/stylex'
import { useState } from 'react'
import { Button } from '@qualy/ui/button'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLocale } from '@qualy/web-i18n'
import { LoadFailure, usePageNavigate, usePageTitle } from '@qualy/web-runtime'
import { CopyTemplateDialog } from './CopyTemplateDialog.tsx'
import { useShortWhen } from '../words/when-words.ts'
import { Source, Waiting } from '../list/parts.tsx'
import { PhoneFrame } from '../phone/PhoneFrame.tsx'
import { templateSides, type TemplateSide } from './template-sides.ts'
import { TemplateTab } from './TemplateTab.tsx'
import { useTemplate } from './use-template.ts'
import * as m from '#messages'

// Somebody else's formula in the hand: one of its parts at a time, on the
// whole window.

const styles = stylex.create({
  about: {
    margin: 0,
    paddingBlock: '2px 12px',
    paddingInline: 16,
    fontSize: 14,
    lineHeight: '21px',
    color: tokens.surfaceMutedForeground,
  },
  facts: { display: 'flex', flexWrap: 'wrap', columnGap: 14 },
  code: { minHeight: 0, flexGrow: 1, overflow: 'auto' },
  copy: { height: 34, borderRadius: 9, paddingInline: 13, fontSize: 14 },
})

export function TemplatePhone({
  versionId,
  onBack,
  onVersion,
}: {
  readonly versionId: string
  readonly onBack: () => void
  readonly onVersion: (versionId: string) => void
}) {
  const locale = useLocale()
  const when = useShortWhen()
  const navigate = usePageNavigate()
  const { read, template, client, absent, arriving } = useTemplate(versionId)
  const titleRef = usePageTitle(template?.functionName ?? m.templates_title())
  const [on, setOn] = useState<'code' | TemplateSide>('code')
  const [copying, setCopying] = useState(false)
  if (absent !== null) {
    return (
      <LoadFailure
        failure={absent}
        onRetry={() => void read.refetch()}
        retrying={read.isFetching}
        back={{ page: 'assessment-formula/templates', label: m.templates_goneBack() }}
      />
    )
  }
  return (
    <>
      <PhoneFrame<'code' | TemplateSide>
        name={template?.functionName ?? ''}
        titleRef={titleRef}
        onBack={onBack}
        ends={
          <Button
            data-testid="template-copy"
            disabled={template === undefined || arriving}
            onClick={() => setCopying(true)}
            className={stylex.props(styles.copy).className}
          >
            {m.templates_copyShort()}
          </Button>
        }
        above={
          template === undefined ? null : (
            <div {...stylex.props(styles.about)}>
              {template.description}
              <span {...stylex.props(styles.facts)}>
                <span>{template.authorName}</span>
                <span>
                  {m.templates_version({
                    release: template.releaseName,
                    when: when(template.publishedAt, locale),
                  })}
                </span>
              </span>
            </div>
          )
        }
        tabs={[
          { key: 'code', label: m.editor_phoneSourceTab() },
          ...(template === undefined ? [] : templateSides(template)),
        ]}
        on={on}
        onTab={setOn}
      >
        {template === undefined ? (
          <Waiting />
        ) : on === 'code' ? (
          <div data-testid="template-source" {...stylex.props(styles.code)}>
            <Source source={template.source} client={client} />
          </div>
        ) : (
          <TemplateTab side={on} template={template} onVersion={onVersion} />
        )}
      </PhoneFrame>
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
