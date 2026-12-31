import { Fragment } from 'react'
import * as stylex from '@stylexjs/stylex'
import { RailBack, RailEntry, RailFold, RailList } from '@qualy/ui/rail'
import { rail as at } from '@qualy/ui/rail/widths.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { PageLink } from '@qualy/web-runtime'
import { LEAVES, type SetupLeaf } from './parts.ts'
import { useSays } from './Says.tsx'
import type { Setup } from './setup.ts'
import * as m from '#messages'

// The pages one question is set up on, beside the one that is open: the way
// back to it, what it is called and how it stands, and what each page says of
// it now or still wants.

const styles = stylex.create({
  head: { flexShrink: 0, paddingBlockStart: 18 },
  // what is under it begins as far below as the name does where that is told
  backSlim: {
    position: 'relative',
    marginBlockEnd: { default: 0, [at.slim]: 8 },
    paddingBlockEnd: { default: 0, [at.slim]: 8 },
  },
  named: { display: { default: 'block', [at.slim]: 'none' }, paddingBlockEnd: 21 },
  name: {
    display: '-webkit-box',
    overflow: 'hidden',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 3,
    margin: 0,
    paddingBlockStart: 4,
    paddingInline: '24px 20px',
    fontSize: 17,
    lineHeight: '25px',
    fontWeight: 600,
    letterSpacing: '-0.005em',
    overflowWrap: 'anywhere',
  },
  unnamed: { color: tokens.mutedForeground },
  state: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    margin: 0,
    paddingBlockStart: 3,
    paddingInline: '24px 12px',
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
  },
  dot: { width: 7, height: 7, flexShrink: 0, borderRadius: '50%', backgroundColor: marks.due },
  used: { backgroundColor: marks.settled },
  stopped: { backgroundColor: marks.past },
  version: { color: tokens.mutedForeground },
  list: { gap: 2 },
  rule: {
    width: { default: 'calc(100% - 22px)', [at.slim]: 50 },
    height: 1,
    marginBlock: 10,
    marginInline: { default: 0, [at.slim]: 11 },
    borderWidth: 0,
    backgroundColor: tokens.border,
  },
  icon: { width: '100%', height: '100%' },
})

export function SetupRail({ setup, leaf }: { setup: Setup; leaf: SetupLeaf }) {
  const { work, question, owed, to } = setup
  const { draft, item, status } = question
  const says = useSays(setup)
  const title = draft.title.trim()
  const named = title === '' ? m.items_untitled() : title
  const revision = item?.currentRevision?.revisionNo
  return (
    <>
      <div data-enters="start" {...stylex.props(styles.head)}>
        <RailBack
          label={m.items_tab()}
          xstyle={styles.backSlim}
          link={(key) => (
            <PageLink
              page="assessment/batch-items"
              params={{ batchId: work.batchId }}
              {...(item === null ? {} : { search: { question: item.id } })}
              data-testid="setup-back"
              {...key}
            />
          )}
        />
        <div {...stylex.props(styles.named)}>
          <p title={named} {...stylex.props(styles.name, title === '' && styles.unnamed)}>
            {named}
          </p>
          <p
            data-testid="setup-standing"
            data-standing={status ?? 'new'}
            {...stylex.props(styles.state)}
          >
            <span
              aria-hidden
              {...stylex.props(
                styles.dot,
                status === 'active' && styles.used,
                status === 'voided' && styles.stopped,
              )}
            />
            {(status === 'active'
              ? m.items_structureStatusLive
              : status === 'voided'
                ? m.items_statusVoided
                : m.items_statusDraft)()}
            {revision !== undefined && (
              <span {...stylex.props(styles.version)}>{m.items_versionNo({ no: revision })}</span>
            )}
          </p>
        </div>
      </div>
      <RailList label={m.setup_pages()} xstyle={styles.list}>
        {LEAVES.map(({ leaf: page, icon: Icon, name }) => {
          const owes = page === 'versions' ? undefined : owed[page]
          return (
            <Fragment key={page}>
              {page === 'versions' && <hr {...stylex.props(styles.rule)} />}
              <RailEntry
                id={page}
                icon={<Icon {...stylex.props(styles.icon)} />}
                label={name({})}
                chosen={page === leaf}
                under={owes ?? says[page]}
                due={owes !== undefined}
                onPick={() => to(page)}
              />
            </Fragment>
          )
        })}
      </RailList>
      <RailFold preference="workbench-rail-folded" label={m.setup_fold()} />
    </>
  )
}
