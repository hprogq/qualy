import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { authTerms } from '@qualy/auth-contract/terms'
import { useWhen } from '@qualy/plugin-assessment/client/round'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { useList } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { publicationApi, type PublicationDetail } from '../api.ts'
import { sayFailure } from '../refusals.ts'
import { useMoment, useWindowWords } from '../words.ts'
import type { CheckKind } from './tabs.ts'
import { WayPicture } from './settings/WayPicture.tsx'
import type { Checks } from './use-checks.ts'
import { useRanksWord, wayOf, withinWord } from './words.ts'
import * as m from '#messages'

// What is about to be shown to whom and when, once more before it is: the
// last look at it, with whatever is still worth one. The copy and the
// settings that were looked at are what gets confirmed, and nothing that
// changed in the meantime.

const styles = stylex.create({
  body: { display: 'flex', flexDirection: 'column', gap: 12 },
  said: {
    display: 'flex',
    flexDirection: { default: 'row', [breakpoints.phone]: 'column' },
    gap: { default: 22, [breakpoints.phone]: 14 },
    paddingBlock: 18,
    paddingInline: 20,
    borderRadius: 12,
    backgroundColor: tokens.surfaceMuted,
  },
  picture: { width: 150, height: 72, flexShrink: 0 },
  facts: {
    display: 'grid',
    minWidth: 0,
    flexGrow: 1,
    gridTemplateColumns: 'fit-content(7rem) minmax(0, 1fr)',
    columnGap: 14,
    rowGap: 7,
    margin: 0,
    fontSize: 14,
    lineHeight: '22px',
  },
  name: { color: tokens.mutedForeground },
  says: { margin: 0, overflowWrap: 'anywhere', textWrap: 'pretty' },
  notes: {
    margin: 0,
    paddingBlock: 6,
    paddingInline: 20,
    borderRadius: 12,
    listStyle: 'none',
    fontSize: 14,
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 8%, transparent)`,
    boxShadow: `inset 0 0 0 1px color-mix(in oklab, ${tokens.warning} 34%, transparent)`,
  },
  note: { display: 'flex', minHeight: 38, alignItems: 'center', gap: 12, paddingBlock: 6 },
  noteSays: { minWidth: 0, flexGrow: 1 },
  go: {
    flexShrink: 0,
    padding: 0,
    font: 'inherit',
    fontWeight: 500,
    color: tokens.warningForeground,
    textDecorationLine: 'underline',
    textDecorationColor: `color-mix(in oklab, ${tokens.warningForeground} 35%, transparent)`,
    textUnderlineOffset: 4,
    backgroundColor: 'transparent',
    borderRadius: 4,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
})

export function ConfirmDialog({
  open,
  publication,
  checks,
  onLook,
  onClose,
}: {
  open: boolean
  publication: PublicationDetail
  checks: Checks
  /** to one of the things worth a look */
  onLook: (check: CheckKind) => void
  onClose: () => void
}) {
  const api = useApi(publicationApi)
  const query = useApiQuery(publicationApi)
  const queryClient = useQueryClient()
  const exact = useMoment()
  const { moment } = useWhen()
  const windowOf = useWindowWords()
  const ranksOf = useRanksWord()
  const listed = useList()
  const number = useTerm(authTerms.businessNumber)
  const { audience, levels, appeals, contentHash, revision } = publication
  const confirm = useApiMutation({
    mutationFn: () =>
      api.assessmentPublication.confirmPublication({
        params: { publicationId: publication.id },
        payload: { contentHash, revision },
      }),
    onSuccess: ({ publication: { state, opensAt } }) => {
      toast.success(
        state === 'open'
          ? m.confirm_doneOpen()
          : opensAt === null
            ? m.confirm_done()
            : m.confirm_doneAt({ at: moment(Date.parse(opensAt)) }),
      )
      onClose()
    },
    onError: (error) => toast.error(sayFailure(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: query.assessmentPublication.key() }),
  })
  const shown = [
    m.results_name(),
    ...(audience.numbers ? [number] : []),
    ...(audience.others === 'groups'
      ? [m.list_groups()]
      : audience.others === 'items'
        ? [m.list_someItems({ count: audience.items.length })]
        : []),
    m.results_total(),
  ]
  const facts = [
    [m.fold_way(), wayOf(audience)],
    ...(audience.ranks.length === 0 ? [] : [[m.level_title(), ranksOf(audience, levels)]]),
    ...(audience.others === 'none'
      ? []
      : [
          [
            m.tab_people(),
            m.confirm_list({ whom: withinWord(audience, levels), shown: listed(shown) }),
          ],
        ]),
    [m.fact_window(), windowOf(publication)],
    ...(appeals === null
      ? []
      : [[m.confirm_appeals(), appeals ? m.confirm_appealsOpen() : m.confirm_appealsClosed()]]),
    [m.fact_asOfShort(), exact(publication.asOf)],
    [m.ring_people(), m.units_people({ count: publication.people })],
  ] as const
  const notes = [
    ...(publication.replaces === null
      ? []
      : [
          {
            key: 'replaces',
            says: m.before_replaces({ name: publication.replaces.name }),
            check: null,
          },
        ]),
    ...checks.checks.flatMap(({ kind, note }) =>
      note === null ? [] : [{ key: kind, says: note, check: kind }],
    ),
  ]
  return (
    <FormDialog
      open={open}
      size="medium"
      title={m.confirm_title({ name: publication.name })}
      description={m.confirm_hint()}
      onClose={confirm.isPending ? () => {} : onClose}
      restfulFocus
      footer={
        <>
          <Button variant="outline" disabled={confirm.isPending} onClick={onClose}>
            {commonMessages.action_cancel()}
          </Button>
          <Button
            data-testid="publication-confirm"
            disabled={confirm.isPending}
            onClick={() => confirm.mutate()}
          >
            {confirm.isPending ? m.confirm_working() : m.act_confirm()}
          </Button>
        </>
      }
    >
      <div {...stylex.props(styles.body)}>
        <div {...stylex.props(styles.said)}>
          <WayPicture
            list={audience.others !== 'none'}
            ranks={audience.ranks.length > 0}
            xstyle={styles.picture}
          />
          <dl {...stylex.props(styles.facts)}>
            {facts.map(([name, says]) => (
              <div key={name} style={{ display: 'contents' }}>
                <dt {...stylex.props(styles.name)}>{name}</dt>
                <dd {...stylex.props(styles.says)}>{says}</dd>
              </div>
            ))}
          </dl>
        </div>
        {notes.length > 0 && (
          <ul data-testid="confirm-notes" {...stylex.props(styles.notes)}>
            {notes.map(({ key, says, check }) => (
              <li key={key} {...stylex.props(styles.note)}>
                <span {...stylex.props(styles.noteSays)}>{says}</span>
                {check !== null && (
                  <button
                    type="button"
                    aria-label={m.confirm_lookAt({ what: says })}
                    onClick={() => onLook(check)}
                    {...stylex.props(styles.go)}
                  >
                    {m.confirm_look()}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </FormDialog>
  )
}
