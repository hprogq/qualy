import * as stylex from '@stylexjs/stylex'
import { formatPlatformFailure, isApiErrorCode } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { usePageNavigate } from '@qualy/web-runtime'
import { Button } from '@qualy/ui/button'
import { Folio, FolioBody, FolioSheet } from '@qualy/ui/folio'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { OwnClaims } from '../claims/own/use-own-claims.ts'
import * as m from '#messages'

// The result could not be worked out: no figure of it would be true, so none
// is drawn - only why, and what can be done.

const styles = stylex.create({
  room: { width: '100%', maxWidth: 1240, marginInline: 'auto' },
  words: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 6,
    maxWidth: 420,
    marginInline: 'auto',
    paddingBlock: 96,
    paddingInline: 24,
    textAlign: 'center',
  },
  title: { margin: 0, fontSize: 16, lineHeight: '24px', fontWeight: 600 },
  hint: { margin: 0, color: tokens.mutedForeground, textWrap: 'pretty' },
  keys: {
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginBlockStart: 14,
  },
})

export function Unscored({ own }: { own: OwnClaims }) {
  const navigate = usePageNavigate()
  const tooLarge = isApiErrorCode(own.scoreless, 'ASSESSMENT_SCORING_ACCOUNT_TOO_LARGE')
  return (
    <Folio xstyle={styles.room}>
      <FolioSheet alone label={m.result_tab()}>
        <FolioBody>
          <section
            data-testid="result-unavailable"
            data-reason={tooLarge ? 'too-large' : 'unavailable'}
            {...stylex.props(styles.words)}
          >
            <h1 {...stylex.props(styles.title)}>
              {(tooLarge ? m.result_tooLargeTitle : m.result_unavailableTitle)()}
            </h1>
            <p {...stylex.props(styles.hint)}>
              {tooLarge ? formatPlatformFailure(own.scoreless) : m.result_unavailableHint()}
            </p>
            <div {...stylex.props(styles.keys)}>
              {!tooLarge && (
                <Button
                  aria-busy={own.retrying || undefined}
                  onClick={() => {
                    if (!own.retrying) own.retry()
                  }}
                >
                  {commonMessages.action_retry()}
                </Button>
              )}
              <Button
                variant="outline"
                onClick={() =>
                  navigate('assessment/batch-my-entries', { params: { batchId: own.batch.id } })
                }
              >
                {m.result_goEntries()}
              </Button>
            </div>
          </section>
        </FolioBody>
      </FolioSheet>
    </Folio>
  )
}
