import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { HistoryIcon } from 'lucide-react'
import * as commonMessages from '@qualy/web-i18n/messages'
import { LoadFailure, useLoadFailure } from '@qualy/web-runtime'
import { useWhen } from '@qualy/web-runtime/when'
import { ConfirmDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Nothing } from '@qualy/ui/nothing'
import { Words } from '@qualy/ui/outline'
import { useLingering } from '@qualy/ui/use-lingering'
import type { HeldPart } from '../../../../surfaces.ts'
import { calculatorOf } from '../../editor/reads.ts'
import { leafName } from '../parts.ts'
import { useSays } from '../Says.tsx'
import type { Setup } from '../setup.ts'
import { Changed, ChangedNames, PARTS } from './Changed.tsx'
import { HandledPart } from './Handled.tsx'
import { useUnsaved, useVersions, type Version } from './use-versions.ts'
import { styles } from './version-styles.ts'
import * as m from '#messages'

const UNSAVED = 'unsaved'

type Asked = { readonly kind: 'drop' } | { readonly kind: 'back'; readonly version: Version }

/** everything the page has to show, for the desk and for the hand */
export const useVersionPages = (setup: Setup) => {
  const { read, versions } = useVersions(setup)
  const unsaved = useUnsaved(setup)
  const [asked, setAsked] = useState<Asked | null>(null)
  const { question, readOnly, putBack } = setup
  const { item, dirty, written } = question
  const newest = versions[0]
  const shown = useLingering(asked)
  const failure = useLoadFailure()
  const { day } = useWhen()

  const rows = [
    ...(unsaved === null
      ? []
      : [
          {
            key: UNSAVED,
            name: question.proposed?.title ?? m.versions_unsaved(),
            says: <ChangedNames setup={setup} compared={unsaved} />,
            at: '',
            tone: 'unkept' as const,
          },
        ]),
    ...versions.map((version, index) => ({
      key: version.record.id,
      name: m.items_versionNo({ no: version.record.revisionNo }),
      says: version.first ? (
        m.versions_first()
      ) : version.compared === null ? null : (
        <ChangedNames setup={setup} compared={version.compared} />
      ),
      at: day(Date.parse(version.record.createdAt)),
      tone: index === 0 ? ('live' as const) : null,
    })),
  ]
  const viewOf = (key: string, onGone: () => void): ReactNode => {
    if (key === UNSAVED)
      return (
        unsaved !== null &&
        newest !== undefined && (
          <>
            <header data-enters="" {...stylex.props(styles.head)}>
              <div {...stylex.props(styles.titled)}>
                <h2 {...stylex.props(styles.title)}>
                  {question.proposed?.title ?? m.versions_unsaved()}
                </h2>
                <p {...stylex.props(styles.who)}>
                  {m.versions_against({ no: newest.record.revisionNo })}
                </p>
              </div>
              {!readOnly && (
                <Button
                  variant="outline"
                  data-testid="versions-drop"
                  // nothing written here is lost with what somebody else proposed
                  onClick={() => {
                    if (written) return setAsked({ kind: 'drop' })
                    question.discard()
                    onGone()
                  }}
                >
                  {m.items_versionDiscard()}
                </Button>
              )}
            </header>
            <Changed setup={setup} compared={unsaved} />
          </>
        )
      )
    const version = versions.find(({ record }) => record.id === key)
    if (version === undefined) return null
    const { record, compared, first } = version
    return (
      <>
        <header data-enters="" {...stylex.props(styles.head)}>
          <div {...stylex.props(styles.titled)}>
            <h2 {...stylex.props(styles.title)}>
              {m.items_versionNo({ no: record.revisionNo })}
              {version === newest && (
                <span {...stylex.props(styles.now)}>{m.items_versionNow()}</span>
              )}
            </h2>
            <VersionWho version={version} />
          </div>
          {version !== newest && !readOnly && question.proposed === undefined && (
            <Button
              variant="outline"
              data-testid="versions-back"
              onClick={() => {
                if (dirty) return setAsked({ kind: 'back', version })
                putBack(record)
                onGone()
              }}
            >
              {m.items_versionPutBack()}
            </Button>
          )}
        </header>
        {record.reason !== null && record.reason.trim() !== '' && (
          <p data-testid="version-reason" {...stylex.props(styles.why)}>
            {record.reason}
          </p>
        )}
        {first ? (
          <Began setup={setup} version={version} />
        ) : (
          compared !== null && (
            <>
              <Changed setup={setup} compared={compared} />
              <HandledPart handled={record.handled} />
            </>
          )
        )}
      </>
    )
  }
  const none =
    item === null ? (
      <Nothing
        fills
        headingLevel={2}
        icon={HistoryIcon}
        title={m.versions_none()}
        says={m.versions_noneSays()}
      />
    ) : read.isPending ? (
      <Waits />
    ) : read.data === undefined ? (
      <LoadFailure
        size="section"
        failure={failure.of(read.error)}
        onRetry={() => void read.refetch()}
        retrying={read.isFetching}
      />
    ) : null
  /** what replacing or letting go of what is not saved would do, asked before it is done */
  const asks = (onGone: () => void) =>
    shown !== null && (
      <ConfirmDialog
        open={asked !== null}
        {...(shown.kind === 'drop'
          ? {
              title: m.versions_dropTitle(),
              description: m.versions_dropSays({ no: newest?.record.revisionNo ?? 1 }),
              confirmLabel: m.items_versionDiscard(),
            }
          : {
              title: m.versions_backTitle({ no: shown.version.record.revisionNo }),
              description: m.versions_backSays(),
              confirmLabel: m.versions_back(),
            })}
        cancelLabel={commonMessages.action_cancel()}
        onConfirm={() => {
          if (shown.kind === 'drop') question.discard()
          else putBack(shown.version.record)
          setAsked(null)
          onGone()
        }}
        onCancel={() => setAsked(null)}
      />
    )
  const older = read.hasNextPage && (
    <Button
      variant="ghost"
      size="sm"
      disabled={read.isFetching}
      onClick={() => void read.fetchNextPage()}
    >
      {m.versions_older()}
    </Button>
  )
  return { rows, viewOf, none, asks, older }
}

/** where the versions will stand, while they are on their way */
function Waits() {
  return (
    <div aria-hidden {...stylex.props(styles.page)}>
      <div {...stylex.props(styles.halves)}>
        <div {...stylex.props(styles.list)}>
          {[92, 118, 74].map((width) => (
            <div key={width} {...stylex.props(styles.item, styles.waits)}>
              <span {...stylex.props(styles.dot)} />
              <span {...stylex.props(styles.words)}>
                <Words w={48} />
                <Words w={width} />
              </span>
            </div>
          ))}
        </div>
        <div {...stylex.props(styles.view)}>
          <Words w={76} h={18} />
          <Words w={168} />
        </div>
      </div>
    </div>
  )
}

function VersionWho({ version: { record } }: { version: Version }) {
  const { moment } = useWhen()
  return (
    <p {...stylex.props(styles.who)}>
      {record.authorName}
      <time
        dateTime={record.createdAt}
        {...stylex.props(record.authorName !== null && styles.when)}
      >
        {moment(Date.parse(record.createdAt))}
      </time>
    </p>
  )
}

/** the version a question began with has nothing before it: what it was, page by page */
function Began({ setup, version: { draft, record } }: { setup: Setup; version: Version }) {
  const says = useSays({
    ...setup,
    question: {
      ...setup.question,
      draft,
      chosenCalculator: calculatorOf(draft),
      parts: Object.fromEntries(
        Object.entries(record.parts ?? {}).map(([key, kept]): [string, HeldPart] => [
          key,
          { held: kept, sent: null },
        ]),
      ),
    },
  })
  return (
    <section data-enters="" {...stylex.props(styles.began)}>
      <h3 {...stylex.props(styles.beganName)}>{m.versions_first()}</h3>
      <dl {...stylex.props(styles.beganRows)}>
        {PARTS.map((part) => (
          <div key={part} {...stylex.props(styles.beganRow)}>
            <dt {...stylex.props(styles.beganWhat)}>{leafName(part)}</dt>
            <dd {...stylex.props(styles.beganSays)}>{says[part]}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
