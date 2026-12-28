import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useList } from '@qualy/web-i18n'
import { PageLink } from '@qualy/web-runtime'
import type { ImportedCharter } from '../api.ts'
import { Sparkle } from '../kit/Sparkle.tsx'
import { Tag } from '../kit/Tag.tsx'
import { lockedWords, unreadableWords, wayWords } from '../words/reading-words.ts'
import { Reads, Uploads } from './Reads.tsx'
import type { Upload } from './use-uploads.ts'
import { type ImportActs, useImportActs } from './use-import-acts.ts'
import * as m from '#messages'

const styles = stylex.create({
  row: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'minmax(0, 1fr) 326px',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
    columnGap: 28,
    rowGap: 10,
    minHeight: 68,
    boxSizing: 'border-box',
    alignItems: 'center',
    paddingBlock: 11,
    paddingInline: { default: 28, [breakpoints.phone]: 16 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  words: { minWidth: 0 },
  top: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 10 },
  name: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: 600,
  },
  code: { flexShrink: 0, fontSize: 13, color: tokens.mutedForeground },
  says: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'center',
    gap: 6,
    marginBlockStart: 1,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
  },
  cut: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: { default: 'nowrap', [breakpoints.phone]: 'normal' },
  },
  ends: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'center',
    justifyContent: { default: 'flex-end', [breakpoints.phone]: 'flex-start' },
    gap: 8,
  },
  word: {
    marginInlineEnd: 'auto',
    fontSize: 13,
    color: tokens.surfaceMutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  secret: {
    width: { default: 190, [breakpoints.phone]: 'auto' },
    flexGrow: { default: 0, [breakpoints.phone]: 1 },
  },
  unlock: { display: 'contents' },
})

const small = { size: 'sm', variant: 'outline' } as const
const smaller = { size: 'sm', variant: 'ghost' } as const

function Row({
  name,
  tag,
  code,
  made = false,
  says,
  children,
  ...marks
}: {
  readonly name: string
  readonly tag?: string | null
  readonly code?: string | null
  /** a model wrote what it says */
  readonly made?: boolean
  readonly says: string
  readonly children: ReactNode
  readonly 'data-state'?: string
}) {
  return (
    <li data-testid="charter-import" {...marks} {...stylex.props(styles.row)}>
      <div {...stylex.props(styles.words)}>
        <div {...stylex.props(styles.top)}>
          <span title={name} {...stylex.props(styles.name)}>
            {name}
          </span>
          {tag && <Tag tone="due">{tag}</Tag>}
          {code && <span {...stylex.props(styles.code)}>{code}</span>}
        </div>
        <div {...stylex.props(styles.says)}>
          {made && <Sparkle size={13} />}
          <span title={says} {...stylex.props(styles.cut)}>
            {says}
          </span>
        </div>
      </div>
      <div {...stylex.props(styles.ends)}>{children}</div>
    </li>
  )
}

/** asks for what a file opens with */
function Unlock({ acts }: { readonly acts: ImportActs }) {
  const [password, setPassword] = useState('')
  return (
    <form
      {...stylex.props(styles.unlock)}
      onSubmit={(event) => {
        event.preventDefault()
        if (password !== '' && !acts.busy) acts.unlock.mutate(password)
      }}
    >
      <Input
        type="password"
        autoComplete="off"
        aria-label={m.locked_password()}
        placeholder={m.locked_passwordPlaceholder()}
        value={password}
        maxLength={255}
        onChange={(event) => setPassword(event.target.value)}
        className={stylex.props(styles.secret).className}
      />
      <Button type="submit" variant="outline" disabled={password === '' || acts.busy}>
        {m.locked_go()}
      </Button>
    </form>
  )
}

/** what is to be said of one in a line, and whether a model said it */
const useSays = (one: ImportedCharter): { readonly says: string; readonly made: boolean } => {
  const list = useList()
  const { state, reason, likely, unclear, ahead, summary, drafted, fileName, unit } = one
  switch (state) {
    case 'waiting':
      return { says: ahead > 0 ? m.waits_behind({ count: ahead }) : m.waits_next(), made: false }
    case 'locked':
      return { says: lockedWords(reason), made: false }
    case 'unreadable':
      return { says: unreadableWords(reason), made: false }
    case 'proofreading': {
      if (likely !== null) {
        const { how, unit: whose, title, code } = likely
        const says =
          how === 'same'
            ? m.likely_same({ unit: whose, title })
            : code === null
              ? m.likely_later({ title })
              : m.likely_laterCoded({ title, code })
        return { says, made: false }
      }
      if (unclear.length > 0) {
        const pages = list(unclear.slice(0, 4).map((page) => m.page_name({ page })))
        return { says: m.unclear_says({ pages }), made: false }
      }
      break
    }
    default:
  }
  return summary === null
    ? { says: m.import_file({ name: fileName, unit: unit.name }), made: false }
    : { says: summary, made: drafted.includes('summary') }
}

function Ends({
  one,
  acts,
  onPublish,
}: {
  readonly one: ImportedCharter
  readonly acts: ImportActs
  readonly onPublish: () => void
}) {
  const { state, reason, likely, doubts, pagesLeft, tidying, charterId } = one
  const drop = (
    <Button {...smaller} disabled={acts.busy} onClick={() => acts.drop.mutate()}>
      {m.act_drop()}
    </Button>
  )
  const open = (word: string) => (
    <PageLink page="assessment-basis/charter" params={{ charterId }}>
      <Button {...small}>{word}</Button>
    </PageLink>
  )
  switch (state) {
    case 'locked':
      return reason === 'office' ? drop : <Unlock acts={acts} />
    case 'unreadable':
      return (
        <>
          {reason?.startsWith('gave-up') && (
            <Button {...small} disabled={acts.busy} onClick={() => acts.again.mutate()}>
              {m.act_readAgain()}
            </Button>
          )}
          {drop}
        </>
      )
    case 'waiting':
      return <span {...stylex.props(styles.word)}>{m.waits()}</span>
    case 'reading':
      return <Reads done={one.pagesRead} of={one.pagesTotal} />
    case 'proofreading': {
      if (likely?.how === 'same') {
        return (
          <>
            <PageLink page="assessment-basis/charter" params={{ charterId: likely.id }}>
              <Button {...small}>{m.act_seeThere()}</Button>
            </PageLink>
            {drop}
          </>
        )
      }
      if (likely !== null) {
        return (
          <>
            {likely.kept && (
              <Button {...small} disabled={acts.busy} onClick={() => acts.decide.mutate('edition')}>
                {m.act_asEdition()}
              </Button>
            )}
            <Button {...smaller} disabled={acts.busy} onClick={() => acts.decide.mutate('own')}>
              {m.act_asOwn()}
            </Button>
          </>
        )
      }
      const left =
        doubts > 0
          ? m.left_doubts({ count: doubts })
          : pagesLeft > 0
            ? m.left_pages({ count: pagesLeft })
            : tidying === 'proposed'
              ? m.left_loose()
              : m.left_nothing()
      return (
        <>
          <span {...stylex.props(styles.word)}>{left}</span>
          {open(m.act_proof())}
          {doubts === 0 && pagesLeft === 0 && (
            <Button {...small} disabled={acts.busy} onClick={onPublish}>
              {m.act_publish()}
            </Button>
          )}
        </>
      )
    }
    default:
      return null
  }
}

/** one file on its way into the library: what it is, how far it has got, and what somebody has to do */
export function ImportRow({
  one,
  onPublish,
}: {
  readonly one: ImportedCharter
  readonly onPublish: () => void
}) {
  const acts = useImportActs(one)
  const { says, made } = useSays(one)
  return (
    <Row
      data-state={one.state}
      name={one.title}
      tag={wayWords(one)}
      code={one.code}
      made={made}
      says={says}
    >
      <Ends one={one} acts={acts} onPublish={onPublish} />
    </Row>
  )
}

/** one that is not there yet: it is on its way from this browser */
export function UploadRow({
  file,
  onDrop,
}: {
  readonly file: Upload
  readonly onDrop: () => void
}) {
  const { name, done, failure } = file
  return (
    <Row
      data-state="uploading"
      name={name}
      {...(failure === null ? {} : { tag: m.way_notUploaded() })}
      says={failure ?? m.upload_says()}
    >
      {failure === null ? (
        <Uploads done={done} />
      ) : (
        <Button {...smaller} onClick={onDrop}>
          {m.act_drop()}
        </Button>
      )}
    </Row>
  )
}
