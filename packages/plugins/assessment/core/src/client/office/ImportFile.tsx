import { Effect, Stream } from 'effect'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon } from 'lucide-react'
import { formatPlatformFailure as formatError } from '@qualy/web-i18n'
import { useApi, useApiMutation } from '@qualy/web-runtime'
import { Field } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { downloadFile, fileNameOf } from '@qualy/ui/download'
import { Dropzone } from '@qualy/ui/dropzone'
import { Spinner } from '@qualy/ui/spinner'
import { Textarea } from '@qualy/ui/textarea'
import { toast } from '@qualy/ui/toast'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { assessmentApi } from '../api.ts'
import { dayKeyOf } from '@qualy/ui/instant'
import { useClockZone } from '@qualy/web-runtime/when'
import { type ItemDto, sizeLabel } from '../entry/model.ts'
import { sayEntryFailure } from '../entry/refusals.ts'
import type { Importing } from './use-import.ts'
import type { Office } from './use-office.ts'
import * as m from '#messages'

// The file a list is brought in from: the template it has to be filled in on,
// the file itself, and the reason given to the rows that say none.

const styles = stylex.create({
  parts: { display: 'flex', flexDirection: 'column', gap: 24 },
  title: { margin: 0, fontSize: 14, lineHeight: '22px', fontWeight: 600 },
  says: {
    margin: 0,
    marginBlockStart: 2,
    marginBlockEnd: 9,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
  },
  glyph: { width: 14, height: 14, color: tokens.mutedForeground },
  take: {
    display: 'flex',
    minHeight: { default: 38, [breakpoints.phone]: 46 },
    alignItems: 'center',
    gap: 16,
  },
  many: {
    marginInlineStart: 'auto',
    fontSize: 13,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  drop: { marginBlockStart: 9, minHeight: 92, justifyContent: 'center' },
  dropWords: { display: 'block', fontWeight: 500, color: tokens.foreground },
  dropRule: { display: 'block', fontSize: 13, lineHeight: '20px' },
  sending: { display: 'inline-flex', alignItems: 'center', gap: 8 },
  file: {
    marginBlockStart: 9,
    paddingBlock: 12,
    paddingInline: 14,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: 12,
    backgroundColor: tokens.surface,
  },
  name: { fontWeight: 500, overflowWrap: 'anywhere' },
  about: {
    display: 'flex',
    minHeight: { default: 26, [breakpoints.phone]: 40 },
    alignItems: 'center',
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  again: {
    height: { default: 28, [breakpoints.phone]: 40 },
    marginInlineStart: 'auto',
    marginInlineEnd: -7,
    paddingInline: 7,
    fontSize: 13,
    fontWeight: 400,
    textDecorationLine: 'underline',
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 25%, transparent)`,
    textUnderlineOffset: 4,
  },
})

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

type People = 'none' | 'open' | 'all'

function Templates({ work, item, mostRows }: { work: Office; item: ItemDto; mostRows: number }) {
  const api = useApi(assessmentApi)
  const zone = useClockZone()
  const all = work.contents.data?.people ?? 0
  const open = Math.max(0, all - (work.recorded.get(item.id) ?? 0))
  const take = useApiMutation({
    mutationFn: (people: People) =>
      api.assessment
        .administrativeImportTemplate({ params: { itemId: item.id }, query: { people } })
        .pipe(
          Effect.flatMap(Stream.runCollect),
          Effect.map((chunks) => new Blob([...chunks] as BlobPart[], { type: XLSX })),
        ),
    onSuccess: (content) =>
      downloadFile({
        filename: fileNameOf(
          [item.title, m.office_template(), dayKeyOf(Date.now(), zone)],
          '.xlsx',
        ),
        content,
        type: XLSX,
      }),
    onError: (error) => toast.error(sayEntryFailure(error, { formatError })),
  })
  const choices: readonly { people: People; name: string; about: string; many: number }[] = [
    {
      people: 'none',
      name: m.office_templateBlank(),
      about: m.office_templateBlankSays(),
      many: 0,
    },
    {
      people: 'open',
      name: m.office_templateOpen(),
      about: m.table_people({ count: open }),
      many: open,
    },
    {
      people: 'all',
      name: m.office_templateAll(),
      about: m.table_people({ count: all }),
      many: all,
    },
  ]
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" disabled={take.isPending}>
          {m.office_takeTemplate()}
          <ChevronDownIcon aria-hidden {...stylex.props(styles.glyph)} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {choices.map(({ people, name, about, many }) => {
          // a file nobody could bring back whole is not handed out
          const over = many > mostRows
          return (
            <DropdownMenuItem key={people} disabled={over} onClick={() => take.mutate(people)}>
              <span {...stylex.props(styles.take)}>
                {name}
                <span {...stylex.props(styles.many)}>
                  {over ? m.office_templateMost({ count: mostRows }) : about}
                </span>
              </span>
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function ImportFile({
  work,
  item,
  importing,
}: {
  work: Office
  item: ItemDto
  importing: Importing
}) {
  const { file, sending, columns } = importing
  const mostRows = columns.data?.mostRows ?? 0
  return (
    <div {...stylex.props(styles.parts)}>
      <div>
        <h3 {...stylex.props(styles.title)}>{m.office_template()}</h3>
        <p {...stylex.props(styles.says)}>{m.office_templateSays()}</p>
        <Templates work={work} item={item} mostRows={mostRows} />
      </div>
      <div>
        <h3 {...stylex.props(styles.title)}>{m.office_listFile()}</h3>
        {file === null ? (
          <Dropzone
            accept={{ [XLSX]: ['.xlsx'] }}
            maxFiles={1}
            multiple={false}
            disabled={sending || columns.data?.refused != null}
            onFiles={([chosen]) => chosen !== undefined && importing.send(chosen)}
            onRejected={() => toast.error(m.record_import_reason_notXlsx())}
            xstyle={styles.drop}
          >
            {sending ? (
              <span {...stylex.props(styles.sending)}>
                <Spinner />
                {m.office_importSending()}
              </span>
            ) : (
              <span>
                <span {...stylex.props(styles.dropWords)}>{m.office_chooseFile()}</span>
                <span {...stylex.props(styles.dropRule)}>
                  {m.office_chooseFileSays({ count: mostRows })}
                </span>
              </span>
            )}
          </Dropzone>
        ) : (
          <div data-testid="import-file" {...stylex.props(styles.file)}>
            <div {...stylex.props(styles.name)}>{file.filename}</div>
            <div {...stylex.props(styles.about)}>
              {sizeLabel(Number(file.size))}
              <Button
                variant="ghost"
                onClick={importing.dropFile}
                className={stylex.props(styles.again).className}
              >
                {m.office_chooseAgain()}
              </Button>
            </div>
          </div>
        )}
      </div>
      <Field label={m.office_defaultBasis()} hint={m.office_defaultBasisSays()}>
        {(id, control) => (
          <Textarea
            id={id}
            {...control}
            rows={3}
            maxLength={500}
            placeholder={m.office_basisHint()}
            value={importing.basis}
            onChange={(event) => importing.setBasis(event.target.value)}
          />
        )}
      </Field>
    </div>
  )
}
