import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PanelRightOpenIcon, Trash2Icon, XIcon } from 'lucide-react'
import { ConfirmDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { IconKey } from '@qualy/ui/icon-key'
import { MoreMenu } from '@qualy/ui/more-menu'
import { bench } from '@qualy/ui/theme/bench.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { sheets } from '@qualy/ui/theme/sheets.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as commonMessages from '@qualy/web-i18n/messages'
import { nameOf } from '../paper/words.ts'
import { DRAFT } from '../question-keys.ts'
import { QuestionMenu } from '../question/QuestionMenu.tsx'
import { StoppedLine } from '../question/QuestionSheet.tsx'
import { leafName, LEAVES, type SetupLeaf } from './parts.ts'
import type { Setup } from './setup.ts'
import { Refusal } from './Refusal.tsx'
import * as m from '#messages'

// The head of every page a question is set up on: which page it is, what can
// be done with what is on it, and with the question. Under it is said what
// keeps the question from being saved, with the way to each place.

const styles = stylex.create({
  head: {
    position: 'relative',
    zIndex: 12,
    display: 'flex',
    height: 66,
    boxSizing: 'border-box',
    flexShrink: 0,
    alignItems: 'center',
    gap: 6,
    paddingInlineStart: { default: 28, [bench.slim]: 22 },
    paddingInlineEnd: { default: 24, [bench.slim]: 18 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    backgroundColor: tokens.surface,
  },
  title: {
    flexShrink: 0,
    margin: 0,
    fontSize: 21,
    lineHeight: '30px',
    fontWeight: 600,
    letterSpacing: '-0.012em',
  },
  note: {
    minWidth: 0,
    overflow: 'hidden',
    margin: 0,
    marginInlineStart: 10,
    fontSize: 13.5,
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  space: { minWidth: 0, flexGrow: 1 },
  opens: { gap: 6, paddingInline: 10 },
  // a sheet that is there by itself needs no key to bring it
  opensNear: { display: { default: 'inline-flex', [sheets.near]: 'none' } },
  opensClose: { display: { default: 'inline-flex', [sheets.close]: 'none' } },
  glyph: { width: 15, height: 15 },
  unsaved: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 7,
    marginInline: '6px 8px',
    fontSize: 13,
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  dot: { width: 6, height: 6, flexShrink: 0, borderRadius: '50%', backgroundColor: marks.due },
  words: { display: { default: 'inline', [bench.slim]: 'none' } },
  keys: { display: 'flex', flexShrink: 0, alignItems: 'center', gap: 8 },
  stop: {
    display: 'flex',
    flexShrink: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 8,
    rowGap: 4,
    paddingBlock: 9,
    paddingInline: '28px 18px',
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    fontSize: 13.5,
    lineHeight: '22px',
    backgroundColor: `color-mix(in oklab, ${marks.due} 9%, ${tokens.surface})`,
  },
  stopWord: { marginInlineEnd: 8, fontWeight: 600, color: tokens.warningForeground },
  way: {
    display: 'flex',
    minHeight: 28,
    alignItems: 'center',
    gap: 8,
    paddingInline: 10,
    borderWidth: 0,
    borderRadius: 8,
    font: 'inherit',
    fontWeight: 500,
    textAlign: 'start',
    color: tokens.foreground,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  wayWords: { fontWeight: 400, color: tokens.warningForeground },
  shut: { marginInlineStart: 'auto' },
})

/** saving it, and putting it to use where it is not in use yet */
export function SaveKeys({ setup, wide = false }: { setup: Setup; wide?: boolean }) {
  const { work, question, saving, ask, leaving } = setup
  const { status, item, dirty, proposed } = question
  const seat = wide ? { className: stylex.props(hand.key).className } : {}
  if (work.closed) return null
  // one that is only proposed is taken in, and put to use with the others later
  if (leaving || (item === null && proposed?.makes !== undefined))
    return (
      <Button
        data-testid="setup-save"
        disabled={leaving || saving.busy}
        aria-busy={leaving || saving.busy}
        {...seat}
        onClick={() => saving.send()}
      >
        {m.question_take()}
      </Button>
    )
  if (status === 'voided') {
    return (
      item !== null && (
        <Button data-testid="setup-restore" {...seat} onClick={() => ask({ kind: 'resume', item })}>
          {m.items_restore()}
        </Button>
      )
    )
  }
  const unsaved = dirty || item === null
  const save = (variant: 'default' | 'outline') => (
    <Button
      variant={variant}
      data-testid="setup-save"
      disabled={saving.busy || !unsaved}
      {...seat}
      onClick={() => saving.send()}
    >
      {m.items_save()}
    </Button>
  )
  if (status === 'active') return save('default')
  return (
    <>
      {save('outline')}
      <Button
        data-testid="setup-publish"
        disabled={saving.busy}
        {...seat}
        onClick={() => (unsaved ? saving.send(true) : saving.publish())}
      >
        {m.items_publish()}
      </Button>
    </>
  )
}
const hand = stylex.create({ key: { height: 46, flexGrow: 1, flexBasis: 0, fontSize: 16 } })

/** what else may be done with it, one that was never saved included */
export function SetupMenu({ setup }: { setup: Setup }) {
  const { work, question, edits, ask } = setup
  const { item, draft, proposed, written } = question
  const [leaving, setLeaving] = useState(false)
  if (setup.leaving) return null
  if (item !== null) return <QuestionMenu {...{ work, ask, edits, item }} />
  const leave = proposed?.makes?.onLeave
  if (leave !== undefined) {
    const go = () => {
      work.compositions.drop(setup.composing)
      leave()
    }
    return (
      <>
        <MoreMenu
          label={commonMessages.action_more()}
          testId="question-menu"
          groups={[
            [
              {
                name: m.question_leave(),
                icon: XIcon,
                // what was written here would go with it
                onAct: () => (written ? setLeaving(true) : go()),
              },
            ],
          ]}
        />
        <ConfirmDialog
          open={leaving}
          title={m.question_leaveTitle({ title: nameOf(draft.title) })}
          description={m.question_leaveHint()}
          confirmLabel={m.question_leave()}
          cancelLabel={commonMessages.action_cancel()}
          tone="destructive"
          onConfirm={() => {
            setLeaving(false)
            go()
          }}
          onCancel={() => setLeaving(false)}
        />
      </>
    )
  }
  return (
    <MoreMenu
      label={commonMessages.action_more()}
      testId="question-menu"
      groups={[
        [
          {
            name: m.items_delete(),
            icon: Trash2Icon,
            danger: true,
            onAct: () =>
              ask({
                kind: 'remove',
                question: {
                  key: setup.composing,
                  id: setup.composing.slice(DRAFT.length),
                  groupId: draft.scoreGroupId,
                  title: draft.title,
                  item: null,
                  unsaved: true,
                },
              }),
          },
        ],
      ]}
    />
  )
}

/** that there is something nobody has saved */
export function Unsaved({ setup: { question } }: { setup: Setup }) {
  // that nobody has taken it in yet is said where it says how it stands
  if (!question.dirty || (question.proposed?.makes !== undefined && !question.written)) return null
  const words = question.written ? m.items_listUnsaved() : (question.proposed?.title ?? '')
  return (
    <span data-testid="setup-unsaved" title={words} {...stylex.props(styles.unsaved)}>
      <span aria-hidden {...stylex.props(styles.dot)} />
      <span {...stylex.props(styles.words)}>{words}</span>
    </span>
  )
}

/** why it cannot be saved yet, and the way to each place that wants something */
function Stopped({ setup: { saving, owed, to } }: { setup: Setup }) {
  if (saving.stopped === null) return null
  return (
    <div role="alert" data-testid="setup-stopped" {...stylex.props(styles.stop)}>
      <span {...stylex.props(styles.stopWord)}>
        {saving.stopped === 'publish' ? m.setup_noPublish() : m.setup_noSave()}
      </span>
      {LEAVES.map(({ leaf }) => {
        const words = leaf === 'versions' ? undefined : owed[leaf]
        return (
          words !== undefined && (
            <button
              key={leaf}
              type="button"
              data-testid={`setup-owes-${leaf}`}
              onClick={() => to(leaf)}
              {...stylex.props(styles.way)}
            >
              {leafName(leaf)}
              <span {...stylex.props(styles.wayWords)}>{words}</span>
            </button>
          )
        )
      })}
      <IconKey label={commonMessages.action_close()} onClick={saving.onUnstop} xstyle={styles.shut}>
        <XIcon size={15} aria-hidden />
      </IconKey>
    </div>
  )
}

export function SetupHead({
  setup,
  leaf,
  note,
  tools,
  beside,
}: {
  setup: Setup
  leaf: SetupLeaf
  /** a few words beside the name of the page */
  note?: string | undefined
  /** what can be done with all that is on it */
  tools?: ReactNode
  /** from how much room the preview lies beside it by itself; null where there is none to bring */
  beside: 'near' | 'close' | null
}) {
  const { preview, work, question } = setup
  return (
    <>
      <header {...stylex.props(styles.head)}>
        <h1 {...stylex.props(styles.title)}>{leafName(leaf)}</h1>
        {note !== undefined && <p {...stylex.props(styles.note)}>{note}</p>}
        <span {...stylex.props(styles.space)} />
        {tools}
        {beside !== null && preview.open !== true && (
          <Button
            variant="ghost"
            aria-expanded={false}
            data-testid="preview-open"
            onClick={() => preview.setOpen(true)}
            className={
              stylex.props(
                styles.opens,
                preview.open === undefined &&
                  (beside === 'near' ? styles.opensNear : styles.opensClose),
              ).className
            }
          >
            <PanelRightOpenIcon aria-hidden {...stylex.props(styles.glyph)} />
            {m.preview_open()}
          </Button>
        )}
        {!work.closed && <SetupMenu setup={setup} />}
        <Unsaved setup={setup} />
        <span {...stylex.props(styles.keys)}>
          <SaveKeys setup={setup} />
        </span>
      </header>
      {question.item !== null && <StoppedLine work={work} item={question.item} />}
      <Refusal setup={setup} />
      <Stopped setup={setup} />
    </>
  )
}
