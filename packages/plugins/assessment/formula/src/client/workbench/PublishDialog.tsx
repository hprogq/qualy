import * as stylex from '@stylexjs/stylex'
import { useMemo, useState } from 'react'
import { Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { Textarea } from '@qualy/ui/textarea'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { CheckIcon, XIcon } from 'lucide-react'
import type { FormulaVersionDetail } from '../../api.ts'
import { formulaChanges } from '../../changes.ts'
import type { SavedContent } from '../draft/content.ts'
import { useScores } from '../history/use-scores.ts'
import type { LanguageState } from '../language/use-language.ts'
import { partWords } from '../words/change-words.ts'
import type { StandingCheck } from './draft-standing.ts'
import * as m from '#messages'

// Publishing the draft: naming what is about to be frozen, and seeing what it
// changes and what it stands on before pressing the one button that cannot be
// taken back.
//
// The checks are the page's own reading of the draft. The server asks all of
// it again; what would stop it there is said here, where it can still be put
// right.

const RELEASE_NAME_LIMIT = 100
const RELEASE_NOTES_LIMIT = 1000

const styles = stylex.create({
  part: { display: 'flex', flexDirection: 'column', gap: 6 },
  title: { margin: 0, fontSize: 13, lineHeight: '20px', fontWeight: 500 },
  against: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'repeat(4, minmax(0, 1fr))',
      [breakpoints.phone]: 'repeat(2, minmax(0, 1fr))',
    },
    gap: 12,
    margin: 0,
    paddingBlock: 12,
    paddingInline: 14,
    borderRadius: 10,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 3%, transparent)`,
  },
  what: { margin: 0, fontSize: 12.5, lineHeight: '18px', color: tokens.mutedForeground },
  how: { margin: 0, fontSize: 14, lineHeight: '22px', fontWeight: 600 },
  checks: { margin: 0, padding: 0, listStyle: 'none' },
  check: {
    display: 'flex',
    minHeight: 34,
    alignItems: 'center',
    gap: 11,
    borderTopWidth: { default: 1, ':first-child': 0 },
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
    fontSize: 14,
    lineHeight: '22px',
  },
  mark: { display: 'grid', width: 16, flexShrink: 0, placeItems: 'center' },
  good: { color: marks.settled },
  bad: { color: tokens.danger },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: marks.due },
  lasting: { margin: 0, fontSize: 13, lineHeight: '20px', color: tokens.mutedForeground },
})

/** what the draft is held against: what was published before it, by what it was called */
export interface PublishAgainst {
  readonly language: LanguageState
  readonly version: FormulaVersionDetail
  readonly draft: SavedContent
}

function Against({ language, version, draft }: PublishAgainst) {
  const parts = useMemo(() => partWords(formulaChanges(version, draft)), [version, draft])
  const scores = useScores(language, version, draft)
  const same = m.change_none()
  const facts = [
    [m.change_partCode(), parts.code ?? same],
    [m.parameters_label(), parts.parameters ?? same],
    [m.editor_tests(), parts.examples ?? same],
    [
      m.change_partScores(),
      scores.moved > 0
        ? m.change_scoresMoved({ count: scores.moved })
        : scores.working
          ? m.change_scoresWorking()
          : m.change_scoresSame(),
    ],
  ] as const
  return (
    <section {...stylex.props(styles.part)}>
      <h3 {...stylex.props(styles.title)}>{m.publish_against({ name: version.releaseName })}</h3>
      <dl data-testid="formula-publish-against" {...stylex.props(styles.against)}>
        {facts.map(([what, how]) => (
          <div key={what}>
            <dt {...stylex.props(styles.what)}>{what}</dt>
            <dd {...stylex.props(styles.how)}>{how}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

export function PublishDialog(props: PublishDialogProps) {
  // every opening starts a new publication; a name typed for the last one is
  // not this one's
  const [opening, setOpening] = useState({ open: props.open, count: 0 })
  if (opening.open !== props.open) {
    setOpening({ open: props.open, count: opening.count + (props.open ? 1 : 0) })
  }
  return <Publishing key={opening.count} {...props} />
}

interface PublishDialogProps {
  readonly open: boolean
  /** the draft holds edits that publishing will save first */
  readonly dirty: boolean
  readonly checks: readonly StandingCheck[]
  /** nothing the page can see stands in the way */
  readonly ready: boolean
  /** null for the first there is, which changes nothing */
  readonly against: PublishAgainst | null
  readonly pending: boolean
  /** the words for what is wrong with the name, when the server said */
  readonly nameProblem: string | null
  readonly onClose: () => void
  readonly onPublish: (release: { name: string; notes: string }) => void
}

function Publishing({
  open,
  dirty,
  checks,
  ready,
  against,
  pending,
  nameProblem,
  onClose,
  onPublish,
}: PublishDialogProps) {
  const [name, setName] = useState('')
  const [notes, setNotes] = useState('')
  return (
    <FormDialog
      open={open}
      title={m.publish_title()}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            {m.common_cancel()}
          </Button>
          <Button
            data-testid="formula-publish-confirm"
            disabled={name.trim() === '' || pending || !ready}
            onClick={() => onPublish({ name: name.trim(), notes: notes.trim() })}
          >
            {(pending
              ? m.editor_draftPublishing
              : dirty
                ? m.publish_saveAndConfirm
                : m.publish_confirm)()}
          </Button>
        </>
      }
    >
      <Field label={m.publish_name()} required error={nameProblem}>
        {(id, control) => (
          <Input
            id={id}
            {...control}
            value={name}
            maxLength={RELEASE_NAME_LIMIT}
            placeholder={m.publish_namePlaceholder()}
            onChange={(event) => setName(event.target.value)}
          />
        )}
      </Field>
      <Field label={m.publish_notes()}>
        {(id) => (
          <Textarea
            id={id}
            rows={3}
            value={notes}
            maxLength={RELEASE_NOTES_LIMIT}
            onChange={(event) => setNotes(event.target.value)}
          />
        )}
      </Field>
      {open && against !== null && <Against {...against} />}
      <section {...stylex.props(styles.part)}>
        <h3 {...stylex.props(styles.title)}>{m.publish_checks()}</h3>
        <ul data-testid="formula-publish-checks" {...stylex.props(styles.checks)}>
          {checks.map(({ key, tone, words }) => (
            <li key={key} data-check={key} data-tone={tone} {...stylex.props(styles.check)}>
              <span aria-hidden {...stylex.props(styles.mark)}>
                {tone === 'good' ? (
                  <CheckIcon size={16} strokeWidth={2.6} {...stylex.props(styles.good)} />
                ) : tone === 'bad' ? (
                  <XIcon size={16} strokeWidth={2.6} {...stylex.props(styles.bad)} />
                ) : (
                  <span {...stylex.props(styles.dot)} />
                )}
              </span>
              {words}
            </li>
          ))}
        </ul>
      </section>
      <p {...stylex.props(styles.lasting)}>
        {dirty ? m.publish_lastingUnsaved() : m.publish_lasting()}
      </p>
    </FormDialog>
  )
}
