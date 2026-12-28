'use client'
import * as stylex from '@stylexjs/stylex'
import { BookAIcon } from 'lucide-react'
import { actLog, type ActLogContext } from '@qualy/ui-contract'
import { AtWidth } from '@qualy/ui/at-width'
import * as commonMessages from '@qualy/web-i18n/messages'
import {
  ScreenFill,
  UiSlot,
  useLoadFailure,
  usePageQueryState,
  usePageQueryUpdate,
  usePageTitle,
  useSlotOffered,
  useWayBack,
} from '@qualy/web-runtime'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import {
  ContentsGap,
  ContentsHeading,
  ContentsLine,
  FolioBody,
  FolioFoot,
  FolioHead,
  FolioKey,
  FolioPage,
  FolioSheet,
  FootSpace,
} from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Seek } from '@qualy/web-table/seek'
import { TermLines, TermsHead, TermsWait } from './TermLines.tsx'
import { useTermCount, useTerminology } from './terms.ts'
import { useTermDrafts } from './use-term-drafts.ts'
import * as m from '#messages'

// The words an institution uses in place of the product's own: every term with
// a line to each language, all of them saved together, and what was changed
// before.

const LOG = 'log'
/** so many terms are found by looking */
const FEW = 8
/** more of them than a window holds are not drawn while they are waited for */
const MOST_WAITING = 6

const styles = stylex.create({
  moved: { fontWeight: 600 },
  says: { fontSize: 13, color: tokens.mutedForeground },
  category: {
    margin: 0,
    paddingBlock: '18px 4px',
    paddingInline: layout.pageGutter,
    fontSize: 13,
    lineHeight: '20px',
    fontWeight: 500,
    color: tokens.mutedForeground,
  },
})

export default function TerminologyPage() {
  usePageTitle(m.terminology_title())
  const failures = useLoadFailure()
  const readable = useSlotOffered(actLog)
  const [view] = usePageQueryState('view', '', { history: 'push' })
  const [sought, setSought] = usePageQueryState('q')
  const write = usePageQueryUpdate()
  const read = useTerminology()
  const many = useTermCount()
  const terms = [...(read.data?.terms ?? [])].sort((a, b) => a.order - b.order)
  const categories = [...(read.data?.categories ?? [])]
    .sort((a, b) => a.order - b.order)
    .map((category) => ({
      ...category,
      terms: terms.filter((term) => term.categoryId === category.id),
    }))
    .filter((category) => category.terms.length > 0)
  const drafts = useTermDrafts(terms)
  const log = view === LOG && readable
  const chosen = categories.find((category) => category.id === view)
  const looked = sought.trim().toLowerCase()
  const listed = (chosen === undefined ? categories : [chosen])
    .map((category) => ({
      ...category,
      terms: category.terms.filter((term) =>
        [
          term.label,
          term.description,
          ...Object.values(term.defaults),
          ...Object.values(term.override),
        ]
          .join(' ')
          .toLowerCase()
          .includes(looked),
      ),
    }))
    .filter((category) => category.terms.length > 0)
  const show = (next: string) => write({ view: next, q: '' }, { history: 'push' })
  const title = log ? m.terminology_log() : (chosen?.label ?? m.terminology_all())
  const back = useWayBack({
    page: 'settings/terminology',
    by: ['view'],
    label: commonMessages.action_backTo({ name: m.terminology_title() }),
  })
  return (
    <>
      <ScreenFill />
      <FolioPage
        title={m.terminology_title()}
        opened={view}
        back={back}
        lines={
          <>
            <ContentsLine
              id="all"
              tall
              strong
              name={m.terminology_all()}
              {...(read.data === undefined ? {} : { figure: terms.length })}
              chosen={!log && chosen === undefined}
              onPick={() => show('')}
            />
            {readable && (
              <ContentsLine
                id={LOG}
                name={m.terminology_log()}
                chosen={log}
                onPick={() => show(LOG)}
              />
            )}
            {categories.length > 1 && (
              <>
                <ContentsGap />
                <ContentsHeading>{m.terminology_categories()}</ContentsHeading>
                {categories.map((category) => (
                  <ContentsLine
                    key={category.id}
                    id={category.id}
                    name={category.label}
                    figure={category.terms.length}
                    chosen={!log && chosen?.id === category.id}
                    onPick={() => show(category.id)}
                  />
                ))}
              </>
            )}
          </>
        }
      >
        <FolioSheet>
          <FolioHead
            ruled
            page={m.terminology_title()}
            title={title}
            contentsLabel={m.terminology_choose()}
            {...(view === '' && readable
              ? { handKeys: <FolioKey label={m.terminology_log()} onClick={() => show(LOG)} /> }
              : {})}
            {...(log || terms.length <= FEW
              ? {}
              : {
                  tools: <Seek label={m.terminology_seek()} sought={sought} onSeek={setSought} />,
                })}
          />
          <FolioBody data-testid="terminology-page">
            {log ? (
              <UiSlot
                token={actLog}
                context={{ kinds: ['settings.term'] } satisfies ActLogContext}
              />
            ) : (
              <AsyncSection
                pending={read.isPending && !read.isError}
                error={read.isError && read.data === undefined ? failures.of(read.error) : null}
                retrying={read.isFetching}
                headingLevel={2}
                loadingLabel={commonMessages.state_loading()}
                retryLabel={commonMessages.action_retry()}
                onRetry={() => void read.refetch()}
                skeleton={
                  <>
                    <TermsHead />
                    <TermsWait terms={Math.min(Math.max(1, many), MOST_WAITING)} />
                  </>
                }
              >
                {listed.length === 0 ? (
                  <Nothing
                    fills
                    {...(terms.length === 0
                      ? { icon: BookAIcon, title: m.terminology_empty() }
                      : { state: 'narrowed' as const, title: m.terminology_noMatch() })}
                  />
                ) : (
                  <>
                    <TermsHead />
                    {listed.map((category) => (
                      <div key={category.id} role="group" aria-label={category.label}>
                        {/* at a desk the contents beside it have their names */}
                        {listed.length > 1 && (
                          <AtWidth below={768}>
                            <h2 {...stylex.props(styles.category)}>{category.label}</h2>
                          </AtWidth>
                        )}
                        {category.terms.map((term) => (
                          <TermLines key={term.id} term={term} drafts={drafts} />
                        ))}
                      </div>
                    ))}
                  </>
                )}
              </AsyncSection>
            )}
          </FolioBody>
          {drafts.count > 0 && !log && (
            <FolioFoot acting label={m.terminology_unsaved({ count: drafts.count })}>
              <span role="status" {...stylex.props(styles.moved)}>
                {m.terminology_unsaved({ count: drafts.count })}
              </span>
              <span {...stylex.props(styles.says)}>{m.terminology_takesEffect()}</span>
              <FootSpace />
              <Button variant="ghost" disabled={drafts.saving} onClick={drafts.drop}>
                {m.terminology_drop()}
              </Button>
              <Button disabled={drafts.saving} onClick={() => void drafts.save()}>
                {m.terminology_save()}
              </Button>
            </FolioFoot>
          )}
        </FolioSheet>
      </FolioPage>
    </>
  )
}
