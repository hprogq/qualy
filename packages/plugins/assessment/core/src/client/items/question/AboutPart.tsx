import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon } from 'lucide-react'
import { FactList } from '@qualy/ui/folio'
import { Words } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '@qualy/web-runtime/when'
import type { ItemDto } from '../../entry/model.ts'
import type { StandingDto } from '../paper/dto.ts'
import { isAutomatic } from '../paper/words.ts'
import * as m from '#messages'

// How a question stands beside what it says: how many claims there are to it,
// which version of it is in force, and who made that so.

const styles = stylex.create({
  about: {
    marginBlockStart: 26,
    paddingBlockStart: 20,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
  },
  link: {
    display: 'inline-flex',
    minHeight: { default: 32, [breakpoints.phone]: 44 },
    alignItems: 'center',
    gap: 3,
    marginBlockStart: 8,
    padding: 0,
    borderWidth: 0,
    borderRadius: 4,
    fontFamily: 'inherit',
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    fontWeight: 500,
    color: { default: tokens.surfaceMutedForeground, ':hover': tokens.foreground },
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  goes: { width: 14, height: 14 },
})

export function AboutPart({
  item,
  standing,
  onVersions,
}: {
  item: ItemDto
  /** missing for as long as it is on its way */
  standing: StandingDto | undefined
  onVersions: () => void
}) {
  const { moment } = useWhen()
  const revision = item.currentRevision
  const used = item.status !== 'draft'
  const claims = standing?.claims
  return (
    <div data-testid="question-about" data-enters="" {...stylex.props(styles.about)}>
      <FactList
        of={[
          !isAutomatic(item) && [
            m.paper_claims(),
            claims === undefined ? (
              <Words w={48} />
            ) : claims === 0 ? (
              m.question_claimsNone()
            ) : (
              m.records_many({ count: claims })
            ),
          ],
          [
            m.paper_version(),
            used ? m.items_versionNo({ no: revision?.revisionNo ?? 1 }) : m.question_unused(),
          ],
          revision !== null && [m.question_savedAt(), moment(Date.parse(revision.createdAt))],
          // nobody is known by name where the account is gone, and nobody yet while it is read
          (standing === undefined || standing.savedBy !== null) && [
            m.question_savedBy(),
            standing === undefined ? <Words w={64} /> : standing.savedBy,
          ],
        ]}
      />
      <button type="button" onClick={onVersions} {...stylex.props(styles.link)}>
        {m.question_versions()}
        <ChevronRightIcon aria-hidden {...stylex.props(styles.goes)} />
      </button>
    </div>
  )
}
