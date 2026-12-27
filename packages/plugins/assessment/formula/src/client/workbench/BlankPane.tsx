import * as stylex from '@stylexjs/stylex'
import type { ReactNode } from 'react'
import { Button } from '@qualy/ui/button'
import { generated } from '@qualy/ui/generated'
import { Nothing } from '@qualy/ui/nothing'
import { Room } from '@qualy/ui/room'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layoutPreferenceRoot } from '@qualy/ui/theme/layout-preference.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { SigmaIcon, SparkleIcon } from 'lucide-react'
import * as m from '#messages'

// The ways to begin a formula nobody has written a line of, where its code
// would be: each of them what it leaves behind, and one key.
//
// The pane is as tall as the panel under it leaves it and as wide as the try
// beside it does, so it lays itself out by its own room: the mark goes first,
// then two of them stand side by side, then each keeps its name and its key.

const ROOMY = '@container begin (min-height: 368px)'
/** too low for one under the other, and wide enough for two in a row */
const PAIRS = '@container begin (max-height: 367.98px) and (min-width: 580px)'
const LOW_PAIRS = '@container begin (max-height: 163.98px) and (min-width: 580px)'
const LOW_LIST = '@container begin (max-height: 295.98px) and (max-width: 579.98px)'

const styles = stylex.create({
  pane: { containerName: 'begin', alignItems: 'center' },
  // in the middle while there is room, and from the top where there is none
  seat: {
    boxSizing: 'border-box',
    width: '100%',
    maxWidth: { default: 616, [PAIRS]: 856, [breakpoints.phone]: 616 },
    marginBlock: 'auto',
    paddingBlock: 12,
    paddingInline: { default: 28, [breakpoints.phone]: 16 },
  },
  begin: { padding: 0, paddingBlockStart: 0, paddingBlockEnd: 0, paddingInline: 0 },
  mark: { display: { default: 'none', [ROOMY]: 'grid' } },
  unsaid: { display: { default: 'block', [LOW_PAIRS]: 'none' } },
  ways: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'minmax(0, 1fr)',
      [PAIRS]: 'repeat(2, minmax(0, 1fr))',
    },
    columnGap: 40,
    margin: 0,
    marginBlockStart: { default: 10, [ROOMY]: 14, [LOW_PAIRS]: 0 },
    padding: 0,
    listStyle: 'none',
  },
  way: {
    display: 'flex',
    minHeight: {
      default: 58,
      [breakpoints.phone]: 72,
      [LOW_PAIRS]: 48,
      [LOW_LIST]: 48,
    },
    alignItems: 'center',
    gap: 16,
    paddingBlock: 6,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
  },
  // only where this reader has an assistant, which its key on the page says
  assisted: {
    display: {
      default: 'none',
      [stylex.when.ancestor(':has([data-assistant-key])', layoutPreferenceRoot)]: 'flex',
    },
  },
  words: { minWidth: 0, flexGrow: 1 },
  name: { display: 'block', fontWeight: 600 },
  what: {
    display: { default: 'block', [LOW_PAIRS]: 'none', [LOW_LIST]: 'none' },
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
  key: { minWidth: 88 },
})

function Way({
  name,
  what,
  assisted = false,
  children,
}: {
  readonly name: string
  readonly what: string
  /** it is the assistant's to do */
  readonly assisted?: boolean
  readonly children: ReactNode
}) {
  return (
    <li {...stylex.props(styles.way, assisted && styles.assisted)}>
      <span {...stylex.props(styles.words)}>
        <b {...stylex.props(styles.name)}>{name}</b>
        <span {...stylex.props(styles.what)}>{what}</span>
      </span>
      {children}
    </li>
  )
}

export function BlankPane({
  onDraft,
  onTemplates,
  onDemonstrate,
  onBegin,
}: {
  /** has the assistant write a first one */
  readonly onDraft: () => void
  /** where somebody else's formula can be started from, when this reader may go there */
  readonly onTemplates: (() => void) | null
  /** null until the language it is written in is here */
  readonly onDemonstrate: (() => void) | null
  /** null for as long as it is not known whether it will be here */
  readonly onBegin: (() => void) | null
}) {
  const key = stylex.props(styles.key).className
  return (
    <Room data-testid="formula-empty-source" xstyle={styles.pane}>
      <div {...stylex.props(styles.seat)}>
        <div {...stylex.props(styles.unsaid)}>
          <Nothing
            small
            icon={SigmaIcon}
            title={m.begin_title()}
            xstyle={styles.begin}
            markXstyle={styles.mark}
          />
        </div>
        <ul {...stylex.props(styles.ways)}>
          <Way name={m.begin_assistant()} what={m.begin_assistantHint()} assisted>
            <Button
              variant="outline"
              data-testid="formula-begin-assistant"
              onClick={onDraft}
              className={key}
            >
              <SparkleIcon aria-hidden {...stylex.props(generated.mark)} />
              <span {...stylex.props(generated.ink)}>{m.begin_assistantKey()}</span>
            </Button>
          </Way>
          {onTemplates !== null && (
            <Way name={m.begin_template()} what={m.begin_templateHint()}>
              <Button variant="outline" onClick={onTemplates} className={key}>
                {m.begin_templateKey()}
              </Button>
            </Way>
          )}
          <Way name={m.begin_demonstration()} what={m.begin_demonstrationHint()}>
            <Button
              variant="outline"
              data-testid="formula-begin-demonstration"
              disabled={onDemonstrate === null}
              onClick={() => onDemonstrate?.()}
              className={key}
            >
              {m.begin_demonstrationKey()}
            </Button>
          </Way>
          <Way name={m.editor_startBlank()} what={m.begin_blankHint()}>
            <Button
              variant="outline"
              data-testid="formula-begin-blank"
              disabled={onBegin === null}
              onClick={() => onBegin?.()}
              className={key}
            >
              {m.begin_blankKey()}
            </Button>
          </Way>
        </ul>
      </div>
    </Room>
  )
}
