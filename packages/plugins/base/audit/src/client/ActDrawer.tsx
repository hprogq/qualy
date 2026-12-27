import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { CopyIcon, XIcon } from 'lucide-react'
import { deviceWords } from '@qualy/auth-contract/user-agent'
import { useList } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import {
  numberedPages,
  ObjectLink,
  useApi,
  useApiQuery,
  useLoadFailure,
  useRunApi,
} from '@qualy/web-runtime'
import { useInfiniteQuery, useQuery } from '@qualy/web-runtime/query'
import { useReaderZone, useWhen } from '@qualy/web-runtime/when'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@qualy/ui/collapsible'
import { DetailFrame } from '@qualy/ui/drawer'
import { FactList, FolioLines, LineOf } from '@qualy/ui/folio'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { Seek } from '@qualy/web-table/seek'
import type { AuditActDetail } from '../api.ts'
import { auditApi } from './api.ts'
import { Ended } from './cells.tsx'
import { ChangeWords } from './ChangeWords.tsx'
import { PERSON } from './person.ts'
import { actRead } from './reads.ts'
import { actorWord, actWord } from './words.ts'
import * as m from '#messages'

// One act beside the list it stands in: who did what to which things, what was
// different after it, where it came from, and what the same person did around
// that time.

const styles = stylex.create({
  head: {
    flexShrink: 0,
    paddingBlock: '14px 18px',
    paddingInlineStart: { default: 28, [breakpoints.phone]: layout.pageGutter },
    paddingInlineEnd: { default: 18, [breakpoints.phone]: 8 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  bar: { display: 'flex', minHeight: 32, alignItems: 'center' },
  area: { flexGrow: 1, fontSize: 13, lineHeight: '20px', color: tokens.mutedForeground },
  title: { margin: 0, fontSize: 20, lineHeight: '30px', fontWeight: 600 },
  body: {
    minHeight: 0,
    flexGrow: 1,
    overflowY: 'auto',
    overscrollBehaviorY: 'contain',
    paddingBlock: '20px 28px',
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
  },
  part: { margin: 0, marginBlock: '26px 8px', fontSize: 15, lineHeight: '22px', fontWeight: 600 },
  partNote: { marginInlineStart: 8, fontSize: 13, fontWeight: 400, color: tokens.mutedForeground },
  link: {
    color: 'inherit',
    textDecorationLine: 'underline',
    textDecorationColor: {
      default: `color-mix(in oklab, ${tokens.foreground} 30%, transparent)`,
      ':hover': tokens.foreground,
    },
    textUnderlineOffset: 3,
    borderRadius: 4,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  code: {
    display: 'inline-flex',
    maxWidth: '100%',
    alignItems: 'center',
    gap: 4,
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: 12.5,
    overflowWrap: 'anywhere',
  },
  seek: { marginBlockEnd: 6 },
  name: { minWidth: 0, flexShrink: 0, maxWidth: '60%', overflowWrap: 'anywhere' },
  beside: { minWidth: 0, flexGrow: 1, fontSize: 13, color: tokens.surfaceMutedForeground },
  act: { flexShrink: 0, fontWeight: 500 },
  cut: {
    minWidth: 0,
    flexGrow: 1,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  when: { flexShrink: 0, fontSize: 13, color: tokens.mutedForeground },
  raw: {
    margin: 0,
    marginBlockStart: 8,
    padding: 14,
    borderRadius: tokens.radiusMd,
    backgroundColor: tokens.surfaceInset,
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: 12,
    lineHeight: 1.6,
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
  },
  more: { marginBlockStart: 8, marginInlineStart: -10 },
})

/** a list of things this long is worth looking through */
const MANY = 12

const copy = (text: string): void => {
  void navigator.clipboard
    ?.writeText(text)
    .then(() => toast.success(m.act_copied()))
    .catch(() => toast.error(m.act_copyFailed()))
}

/** an identifier somebody takes to another system */
function Code({ label, children }: { label: string; children: string }) {
  return (
    <span {...stylex.props(styles.code)}>
      {children}
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label={m.act_copy({ label })}
        onClick={() => copy(children)}
      >
        <CopyIcon aria-hidden />
      </Button>
    </span>
  )
}

/** the name of something, leading to its page where there is one */
function Thing({ kind, id, name }: { kind: string | null; id: string | null; name: string }) {
  if (kind === null || id === null) return <>{name}</>
  return (
    <ObjectLink object={{ type: kind, id }} className={stylex.props(styles.link).className ?? ''}>
      {name}
    </ObjectLink>
  )
}

/** everything one act was done to */
function Things({ act }: { act: AuditActDetail }) {
  const api = useApi(auditApi)
  const query = useApiQuery(auditApi)
  const run = useRunApi()
  const [sought, setSought] = useState('')
  const params = { eventId: act.id }
  const asked = sought.trim() === '' ? {} : { search: sought.trim() }
  const read = useInfiniteQuery({
    queryKey: [...query.audit.listAuditActTargets.key({ params, query: asked }), 'pages'],
    ...numberedPages,
    queryFn: ({ pageParam }) =>
      run(api.audit.listAuditActTargets({ params, query: { ...asked, page: String(pageParam) } })),
    placeholderData: (before) => before,
  })
  return (
    <>
      {act.many > MANY && (
        <div {...stylex.props(styles.seek)}>
          <Seek whole label={m.act_seekTargets()} sought={sought} onSeek={setSought} />
        </div>
      )}
      <FolioLines data-testid="act-targets">
        {(read.data?.pages ?? []).flatMap(({ items }) =>
          items.map((one) => (
            <LineOf key={one.id}>
              <span {...stylex.props(styles.name)}>
                <Thing kind={act.targetKind} id={one.targetId} name={one.name ?? m.act_unnamed()} />
              </span>
              <span {...stylex.props(styles.beside)}>
                <ChangeWords changes={one.changes} />
              </span>
            </LineOf>
          )),
        )}
      </FolioLines>
      {read.hasNextPage && (
        <Button
          variant="ghost"
          size="sm"
          disabled={read.isFetchingNextPage}
          onClick={() => void read.fetchNextPage()}
          className={stylex.props(styles.more).className}
        >
          {m.act_moreTargets()}
        </Button>
      )}
    </>
  )
}

function Face({ act, onOpen }: { act: AuditActDetail; onOpen: (eventId: string) => void }) {
  const { moment } = useWhen()
  const listed = useList()
  const who = actorWord(act.actor)
  const details = JSON.stringify(act.details, null, 2)
  return (
    <>
      <FactList
        data-testid="act-facts"
        of={[
          [m.column_time(), moment(Date.parse(act.at))],
          [m.column_actor(), <Thing key="who" kind={PERSON} id={act.actor.id} name={who} />],
          act.many === 1 &&
            act.targets.length > 0 && [
              m.column_target(),
              <Thing key="to" kind={act.targetKind} id={act.targetId} name={act.targets[0]!} />,
            ],
          act.outcome !== 'success' && [m.column_outcome(), <Ended key="ended" of={act} />],
          act.changes.length > 0 && [
            m.column_changes(),
            <ChangeWords key="changes" changes={act.changes} />,
          ],
        ]}
      />
      {act.many > 1 && (
        <>
          <h3 {...stylex.props(styles.part)}>
            {m.column_target()}
            <span {...stylex.props(styles.partNote)}>{m.acts_targets({ count: act.many })}</span>
          </h3>
          <Things act={act} />
        </>
      )}
      <h3 {...stylex.props(styles.part)}>{m.act_source()}</h3>
      <FactList
        of={[
          act.source !== 'http' && [
            m.act_through(),
            { job: m.source_job, cli: m.source_cli, system: m.source_system }[act.source](),
          ],
          act.clientIp !== null && [m.column_ip(), act.clientIp],
          act.userAgent !== null && [
            m.column_device(),
            <span key="agent" title={act.userAgent}>
              {deviceWords(act.userAgent)?.replace(' - ', m.words_and()) ?? m.device_unknown()}
            </span>,
          ],
          act.requestId !== null && [
            m.act_request(),
            <Code key="request" label={m.act_request()}>
              {act.requestId}
            </Code>,
          ],
          act.traceId !== null && [
            m.act_trace(),
            <Code key="trace" label={m.act_trace()}>
              {act.traceId}
            </Code>,
          ],
        ]}
      />
      {act.near.length > 0 && (
        <>
          <h3 {...stylex.props(styles.part)}>
            {m.act_near()}
            <span {...stylex.props(styles.partNote)}>{m.act_nearNote({ name: who })}</span>
          </h3>
          <FolioLines data-testid="act-near">
            {act.near.map((one) => (
              <LineOf key={one.id} onOpen={() => onOpen(one.id)}>
                <span {...stylex.props(styles.act)}>{actWord(one)}</span>
                <span {...stylex.props(styles.cut)}>
                  {one.many > one.targets.length
                    ? m.act_amongMany({ names: listed(one.targets), count: one.many })
                    : listed(one.targets)}
                </span>
                <span {...stylex.props(styles.when)}>{moment(Date.parse(one.at))}</span>
              </LineOf>
            ))}
          </FolioLines>
        </>
      )}
      {details !== '{}' && (
        <Collapsible>
          <CollapsibleTrigger asChild>
            <Button variant="ghost" size="sm" className={stylex.props(styles.more).className}>
              {m.act_raw()}
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <pre data-testid="act-raw" {...stylex.props(styles.raw)}>
              {details}
            </pre>
          </CollapsibleContent>
        </Collapsible>
      )}
    </>
  )
}

export function ActDrawer({
  eventId,
  onOpen,
  onClose,
}: {
  /** none for nothing open */
  eventId: string
  onOpen: (eventId: string) => void
  onClose: () => void
}) {
  const query = useApiQuery(auditApi)
  const failures = useLoadFailure()
  const zone = useReaderZone()
  const read = useQuery({
    ...query.audit.getAuditAct.queryOptions(actRead(eventId, zone)),
    enabled: eventId !== '',
  })
  const areas = useQuery({
    ...query.audit.listAuditAreas.queryOptions({}),
    enabled: eventId !== '',
  })
  const act = read.data?.act
  const area = areas.data?.areas.find(({ id }) => id === act?.areaId)?.name
  return (
    <DetailFrame open={eventId !== ''} onClose={onClose} rises narrow data-testid="act-drawer">
      <header {...stylex.props(styles.head)}>
        <div {...stylex.props(styles.bar)}>
          <span {...stylex.props(styles.area)}>{area}</span>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={commonMessages.action_close()}
            onClick={onClose}
          >
            <XIcon aria-hidden />
          </Button>
        </div>
        <h2 {...stylex.props(styles.title)}>{act == null ? m.act_title() : actWord(act)}</h2>
      </header>
      <div {...stylex.props(styles.body)}>
        <AsyncSection
          pending={read.isPending && !read.isError}
          error={
            read.isError
              ? failures.of(read.error)
              : act === null
                ? failures.missing({
                    copy: { missing: { title: m.act_goneTitle(), description: m.act_goneHint() } },
                  })
                : null
          }
          retrying={read.isFetching}
          headingLevel={3}
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void read.refetch()}
        >
          {act != null && <Face key={act.id} act={act} onOpen={onOpen} />}
        </AsyncSection>
      </div>
    </DetailFrame>
  )
}
