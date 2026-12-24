'use client'
import { LibrarySearch } from './library/LibrarySearch.tsx'
import { FormulaPager } from './library/FormulaPager.tsx'
import { useLocale } from '@qualy/web-i18n'

import {
  useApiMutation,
  useApi,
  PageLink,
  useApiQuery,
  useLoadFailure,
  usePageQueryState,
  usePageQueryUpdate,
  usePageNavigate,
  usePageTitle,
} from '@qualy/web-runtime'

import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { useQuery } from '@qualy/web-runtime/query'
import { useState } from 'react'

import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { Textarea } from '@qualy/ui/textarea'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@qualy/ui/empty'
import { AsyncSection, Feedback, Field, FormDialog } from '@qualy/ui/admin'
import { ChevronRightIcon, PlusIcon, SigmaIcon } from 'lucide-react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { formulaApi } from './api.ts'
import { formulaLanguages } from './language/index.ts'
import { libraryQueryOf } from './library/list-place.ts'

import { LibraryScreen, LibrarySkeleton } from './library/library.tsx'
import { libraryStyles as l, useShortWhen } from './library/library-styles.ts'
import * as commonMessages from '@qualy/web-i18n/messages'
import { refusalWords } from './words/refusal-words.ts'
import * as m from '#messages'

// Every formula this author has, and the way into one.
//
// A row says what a formula is called, what it works out, and whether it
// can be bound to a question yet - which is the published column, and the
// reason the list exists. The parameters are left to the editor and the
// chooser: they matter when you are writing or binding, not when you are
// finding the formula to do either with.

const styles = stylex.create({
  columns: {
    gridTemplateColumns: {
      default: 'minmax(0, 1fr) 10rem 6.5rem 1.25rem',
      [breakpoints.phone]: 'minmax(0, 1fr) 1.25rem',
    },
  },
  published: {
    display: { default: 'flex', [breakpoints.phone]: 'none' },
    minWidth: 0,
    alignItems: 'center',
    gap: 6,
    fontSize: 12,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.foreground,
  },
  standing: { display: 'inline-flex', minWidth: 0, alignItems: 'center', gap: 6 },
  // a publication's name is its author's words, and may run long
  releaseName: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  draftOnly: { color: tokens.mutedForeground },
  dot: {
    width: 6,
    height: 6,
    flexShrink: 0,
    borderRadius: '9999px',
    backgroundColor: tokens.success,
  },
  dotQuiet: {
    backgroundColor: `color-mix(in oklab, ${tokens.mutedForeground} 45%, transparent)`,
  },
  newButton: {
    flexShrink: 0,
    // square around the mark where the word is not drawn, rather than a pill
    // with air on both sides of it
    paddingInline: { default: null, [breakpoints.phone]: 0 },
    width: { default: null, [breakpoints.phone]: 36 },
  },
  newWord: { display: { default: 'inline', [breakpoints.phone]: 'none' } },
})

function NewFormulaDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean
  onClose: () => void
  onCreated: (functionId: string) => void
}) {
  const query = useApiQuery(formulaApi)
  const api = useApi(formulaApi)
  const queryClient = useQueryClient()

  // only where there is something to choose is the choice shown
  const languages = formulaLanguages()
  const [chosen, setChosen] = useState<string | null>(null)
  const language = chosen ?? languages[0]?.id
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [failure, setFailure] = useState<string | null>(null)

  const reset = () => {
    setName('')
    setDescription('')
    setFailure(null)
  }

  const create = useApiMutation({
    mutationFn: () =>
      api.assessmentFormula.createFormulaFunction({
        payload: {
          name: name.trim(),
          language: language ?? '',
          ...(description.trim() === '' ? {} : { description: description.trim() }),
        },
      }),
    onMutate: () => setFailure(null),
    onSuccess: async (result: { function: { id: string } }) => {
      reset()
      await queryClient.invalidateQueries({ queryKey: query.assessmentFormula.key() })
      onCreated(result.function.id)
    },
    onError: (error) => setFailure(refusalWords(error)),
  })

  const ready = name.trim() !== '' && language !== undefined

  const close = () => {
    reset()
    onClose()
  }

  return (
    <FormDialog
      open={open}
      title={m.list_new()}
      onClose={close}
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            {m.common_cancel()}
          </Button>
          <Button disabled={!ready || create.isPending} onClick={() => create.mutate()}>
            {m.create_confirm()}
          </Button>
        </>
      }
    >
      <Field label={m.field_name()} required>
        {(id) => <Input id={id} value={name} onChange={(event) => setName(event.target.value)} />}
      </Field>
      <Field label={m.field_description()}>
        {(id) => (
          <Textarea
            id={id}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        )}
      </Field>
      {languages.length < 2 ? null : (
        <Field label={m.field_language()} hint={m.field_languageHint()}>
          {(id) => (
            <Select value={language} onValueChange={setChosen}>
              <SelectTrigger id={id} data-testid="formula-language">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {languages.map((one) => (
                  <SelectItem key={one.id} value={one.id}>
                    {one.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </Field>
      )}
      {/* the same refusal every form in the product says under its fields */}
      <Feedback message={language === undefined ? m.compile_missing() : failure} />
    </FormDialog>
  )
}

export default function FormulaListPage() {
  const query = useApiQuery(formulaApi)
  const locale = useLocale()
  const shortWhen = useShortWhen()
  const failure = useLoadFailure()
  const titleRef = usePageTitle(m.list_title())
  const navigate = usePageNavigate()
  const [creating, setCreating] = useState(false)

  const [pageParam, setPageParam] = usePageQueryState('page')
  const [search] = usePageQueryState('search')
  const write = usePageQueryUpdate()
  const functions = useQuery({
    // the question as the server drawing the page asks it too (list-place.ts)
    ...query.assessmentFormula.listFormulaFunctions.queryOptions({
      query: libraryQueryOf((key) => (key === 'page' ? pageParam : key === 'search' ? search : '')),
    }),
    meta: { formulaSearch: search },
    placeholderData: (previous, previousQuery) =>
      previousQuery?.meta?.['formulaSearch'] === search ? previous : undefined,
  })
  const items = functions.data?.items ?? []

  const openEditor = (functionId: string) =>
    navigate('assessment-formula/editor', { params: { functionId } })

  // A mark under a thumb and the words beside a pointer: the band is one row
  // at every width, so on a phone the act has to fit beside the page's own
  // name - and the other two pages of this library have no act at all, so
  // anything wider than the mark made this one band taller than theirs.
  const newButton = (
    <Button
      onClick={() => setCreating(true)}
      aria-label={m.list_new()}
      className={stylex.props(styles.newButton).className}
    >
      <PlusIcon />
      <span {...stylex.props(styles.newWord)}>{m.list_new()}</span>
    </Button>
  )

  return (
    <LibraryScreen
      title={m.list_title()}
      description={m.list_hint()}
      titleRef={titleRef}
      actions={newButton}
    >
      <div {...stylex.props(l.page)}>
        <section
          data-formula-results
          tabIndex={-1}
          aria-label={m.pagination_label()}
          aria-busy={functions.isFetching}
          {...stylex.props(l.section)}
        >
          <div {...stylex.props(l.sectionHead)}>
            <span {...stylex.props(l.sectionLabel)}>{m.list_all()}</span>
            <span {...stylex.props(l.spring)} />
            <PageLink
              page="assessment-formula/templates"
              unavailable={null}
              className={stylex.props(l.elsewhere).className}
            >
              {m.navigation_templates()}
              <ChevronRightIcon size={14} aria-hidden />
            </PageLink>
          </div>

          <LibrarySearch value={search} onSearch={(search) => write({ search, page: '' })} />

          <AsyncSection
            pending={functions.isPending}
            error={functions.isError ? failure.of(functions.error) : null}
            framed
            retrying={functions.isFetching}
            loadingLabel={commonMessages.state_loading()}
            retryLabel={commonMessages.action_retry()}
            onRetry={() => void functions.refetch()}
            skeleton={<LibrarySkeleton columns={styles.columns} />}
          >
            <div {...stylex.props(l.sheet)}>
              {items.length === 0 ? (
                <Empty data-testid="formula-list-empty">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <SigmaIcon />
                    </EmptyMedia>
                    <EmptyTitle>
                      {search.trim() ? m.binding_noMatchTitle() : m.list_empty()}
                    </EmptyTitle>
                    <EmptyDescription>
                      {search.trim() ? m.binding_noMatchHint() : m.list_emptyHint()}
                    </EmptyDescription>
                  </EmptyHeader>
                  <EmptyContent>
                    <Button variant="outline" onClick={() => setCreating(true)}>
                      <PlusIcon />
                      {m.list_new()}
                    </Button>
                  </EmptyContent>
                </Empty>
              ) : (
                <>
                  <div {...stylex.props(l.grid, l.headRow, styles.columns)}>
                    <span>{m.list_nameColumn()}</span>
                    <span>{m.list_versionColumn()}</span>
                    <span {...stylex.props(l.end)}>{m.list_updatedColumn()}</span>
                    <span />
                  </div>
                  {items.map((row, index) => {
                    const archived = row.status === 'archived'
                    const published =
                      row.latestVersionNo === null ? (
                        <span {...stylex.props(styles.standing, styles.draftOnly)}>
                          <span aria-hidden {...stylex.props(styles.dot, styles.dotQuiet)} />
                          {m.list_versionNone()}
                        </span>
                      ) : (
                        <span {...stylex.props(styles.standing)}>
                          <span aria-hidden {...stylex.props(styles.dot)} />
                          <span {...stylex.props(styles.releaseName)}>{row.latestReleaseName}</span>
                        </span>
                      )
                    const updated = shortWhen(row.updatedAt, locale)
                    return (
                      <div
                        key={row.id}
                        data-testid="formula-row"
                        data-status={row.status}
                        data-published={row.latestVersionNo ?? undefined}
                        onClick={(event) => {
                          // the name is a real link; a press on it is already on its way
                          if ((event.target as HTMLElement).closest('a') !== null) return
                          openEditor(row.id)
                        }}
                        {...stylex.props(
                          l.grid,
                          l.row,
                          l.divided,
                          index === 0 && l.firstOnPhone,
                          styles.columns,
                        )}
                      >
                        <span {...stylex.props(l.words)}>
                          <span {...stylex.props(l.nameLine)}>
                            <PageLink
                              page="assessment-formula/editor"
                              params={{ functionId: row.id }}
                              className={stylex.props(l.name, archived && l.retired).className}
                            >
                              {row.name}
                            </PageLink>
                            {archived && (
                              <span {...stylex.props(l.tag)}>{m.status_archived()}</span>
                            )}
                          </span>
                          <span
                            {...stylex.props(
                              l.line,
                              (row.description === null || row.description === '') && l.lineNone,
                            )}
                          >
                            {row.description === null || row.description === ''
                              ? m.editor_descriptionNone()
                              : row.description}
                          </span>
                          <span {...stylex.props(l.phoneMeta)}>
                            {published}
                            <span>{updated}</span>
                          </span>
                        </span>
                        <span {...stylex.props(styles.published)}>{published}</span>
                        <span {...stylex.props(l.cell, l.end)}>{updated}</span>
                        <ChevronRightIcon size={14} aria-hidden {...stylex.props(l.glyph)} />
                      </div>
                    )
                  })}
                </>
              )}
            </div>
          </AsyncSection>
          {functions.data && (
            <FormulaPager
              result={functions.data}
              busy={functions.isFetching}
              onPage={(page) => setPageParam(page === 1 ? '' : String(page))}
            />
          )}
        </section>

        <NewFormulaDialog
          open={creating}
          onClose={() => setCreating(false)}
          onCreated={(functionId) => {
            setCreating(false)
            openEditor(functionId)
          }}
        />
      </div>
    </LibraryScreen>
  )
}
