import { useMemo, useState } from 'react'
import { Effect, Stream } from 'effect'
import * as stylex from '@stylexjs/stylex'
import { DownloadIcon } from 'lucide-react'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { formatPlatformFailure as formatError } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation } from '@qualy/web-runtime'
import type { ApiResult } from '@qualy/web-runtime/api'
import { Feedback } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { downloadFile, fileNameOf } from '@qualy/ui/download'
import { Dropzone } from '@qualy/ui/dropzone'
import { Spinner } from '@qualy/ui/spinner'
import { toast } from '@qualy/ui/toast'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { assessmentApi } from '../api.ts'
import { WorkWindow } from '../choosing/WorkWindow.tsx'
import type { StaffDeed } from './deeds.ts'
import { KindKeys } from './KindKeys.tsx'
import { staffRefusal } from './refusals.ts'
import type { Staff } from './use-staff.ts'
import * as m from '#messages'

// Appointments brought in as a list: a template to fill in, the file, and
// every line of it with whether it can be done. The ones that are wrong can be
// left out; nothing is done until it is confirmed.

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const CSV = 'text/csv'
/** as much as one request carries of a file */
const MOST_BYTES = 2_900_000
/** as many lines as are drawn at once; the others come a press at a time */
const SHOWN = 100

type Row = ApiResult<typeof assessmentApi, 'assessment', 'previewAppointmentImport'>['rows'][number]
type Fault = NonNullable<Row['fault']>

const styles = stylex.create({
  body: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexDirection: 'column',
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
    paddingBlock: { default: '18px 24px', [breakpoints.phone]: 16 },
    paddingInline: { default: 26, [breakpoints.phone]: 16 },
  },
  title: { margin: 0, marginBlockEnd: 7, fontSize: 15, lineHeight: '22px', fontWeight: 600 },
  templates: {
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: tokens.radiusLg,
    overflow: 'hidden',
  },
  template: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    alignItems: 'center',
    gap: 12,
    paddingBlock: 8,
    paddingInlineStart: 16,
    paddingInlineEnd: 16,
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    textAlign: 'start',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  templateName: { display: 'block', lineHeight: '22px', fontWeight: 600 },
  templateSays: {
    display: 'block',
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
  },
  glyph: { width: 16, height: 16, flexShrink: 0, marginInlineStart: 'auto' },
  needs: {
    display: 'grid',
    gridTemplateColumns: '92px minmax(0, 1fr)',
    rowGap: 7,
    margin: 0,
    marginBlockStart: 15,
    marginBlockEnd: 24,
    lineHeight: '22px',
  },
  needName: { color: tokens.mutedForeground },
  need: { margin: 0 },
  drop: { minHeight: 112, justifyContent: 'center' },
  dropWords: { display: 'block', fontWeight: 600, color: tokens.foreground },
  dropRule: { display: 'block', fontSize: 13, lineHeight: '20px' },
  sending: { display: 'inline-flex', alignItems: 'center', gap: 8 },
  file: { display: 'flex', alignItems: 'center', gap: 10 },
  fileName: { minWidth: 0, fontSize: 15, fontWeight: 600, overflowWrap: 'anywhere' },
  quiet: { color: tokens.mutedForeground, fontVariantNumeric: 'tabular-nums' },
  again: { marginInlineStart: 'auto' },
  kinds: { marginInline: { default: -20, [breakpoints.phone]: -8 }, marginBlockEnd: -2 },
  tableRoom: { overflowX: 'auto' },
  table: {
    width: '100%',
    minWidth: 620,
    borderCollapse: 'separate',
    borderSpacing: 0,
    tableLayout: 'fixed',
  },
  head: {
    height: 34,
    paddingBlock: 0,
    paddingInlineStart: 0,
    paddingInlineEnd: 10,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    textAlign: 'start',
    fontSize: 13,
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
  cell: {
    paddingBlock: 9,
    paddingInlineStart: 0,
    paddingInlineEnd: 10,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    lineHeight: '22px',
    verticalAlign: 'top',
    overflowWrap: 'anywhere',
  },
  line: { width: 54 },
  who: { width: '30%' },
  role: { width: '18%' },
  result: { width: '26%' },
  name: { fontWeight: 600 },
  number: { marginInlineStart: 8, fontSize: 13, color: tokens.mutedForeground },
  due: { color: tokens.warningForeground },
  gain: { color: tokens.successForeground },
  more: { display: 'flex', justifyContent: 'center', paddingBlock: 14 },
  foot: {
    display: 'flex',
    flexShrink: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
    minHeight: 68,
    boxSizing: 'border-box',
    paddingBlock: 12,
    paddingInlineStart: { default: 26, [breakpoints.phone]: 16 },
    paddingInlineEnd: { default: 24, [breakpoints.phone]: 16 },
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
  },
  skip: { display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' },
  push: { flexGrow: 1 },
  key: {
    height: { default: 38, [breakpoints.phone]: 46 },
    minWidth: 64,
    flexGrow: { default: 0, [breakpoints.phone]: 1 },
  },
})

/** a file's bytes in base64, as the request carries them */
const base64Of = async (file: File): Promise<string> => {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let text = ''
  // a call takes only so many arguments
  for (let at = 0; at < bytes.length; at += 0x8000)
    text += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
  return btoa(text)
}

const useFault = () => {
  const number = useTerm(authTerms.businessNumber)
  return (fault: Fault): string => {
    switch (fault) {
      case 'no-person':
        return m.access_faultNoPerson({ number })
      case 'other-name':
        return m.access_faultOtherName({ number })
      case 'no-role':
        return m.access_faultNoRole()
      case 'no-unit':
        return m.access_faultNoUnit()
      case 'which-unit':
        return m.access_faultWhichUnit()
      case 'bad-until':
        return m.access_faultUntil()
      case 'twice':
        return m.access_faultTwice()
      case 'user-type':
        return m.access_refusedType()
      case 'org-type':
        return m.access_refusedPlace()
      case 'person-disabled':
        return m.access_disabled()
      case 'self-escalation':
        return m.access_notSelf()
      case 'beyond-batch':
        return m.access_roleBeyondBatch()
      case 'authority':
        return m.access_roleAuthority()
      default:
        return m.access_roleUnavailable()
    }
  }
}

function Templates({ work }: { work: Staff }) {
  const api = useApi(assessmentApi)
  const number = useTerm(authTerms.businessNumber)
  const take = useApiMutation({
    mutationFn: (kind: 'duties' | 'blank') =>
      api.assessment
        .appointmentTemplate({ params: { batchId: work.batch.id }, query: { kind } })
        .pipe(
          Effect.flatMap(Stream.runCollect),
          Effect.map((chunks) => new Blob([...chunks] as BlobPart[], { type: XLSX })),
        ),
    onSuccess: (content, kind) =>
      downloadFile({
        filename: fileNameOf(
          [
            work.batch.name,
            kind === 'duties' ? m.access_templateDuties() : m.access_templateBlank(),
          ],
          '.xlsx',
        ),
        content,
        type: XLSX,
      }),
    onError: (error) => {
      toast.error(formatError(error))
    },
  })
  const duties = work.contents.data?.duties ?? 0
  const kinds = [
    ...(duties === 0
      ? []
      : [
          {
            kind: 'duties' as const,
            name: m.access_templateDuties(),
            says: m.access_templateDutiesSays({ count: duties }),
          },
        ]),
    {
      kind: 'blank' as const,
      name: m.access_templateBlank(),
      says: m.access_templateBlankSays(),
    },
  ]
  return (
    <section>
      <h3 {...stylex.props(styles.title)}>{m.access_takeTemplate()}</h3>
      <div {...stylex.props(styles.templates)}>
        {kinds.map(({ kind, name, says }) => (
          <button
            key={kind}
            type="button"
            data-template={kind}
            disabled={take.isPending}
            onClick={() => take.mutate(kind)}
            {...stylex.props(styles.template)}
          >
            <span>
              <span {...stylex.props(styles.templateName)}>{name}</span>
              <span {...stylex.props(styles.templateSays)}>{says}</span>
            </span>
            <DownloadIcon aria-hidden {...stylex.props(styles.glyph)} />
          </button>
        ))}
      </div>
      <dl {...stylex.props(styles.needs)}>
        <dt {...stylex.props(styles.needName)}>{m.office_must()}</dt>
        <dd {...stylex.props(styles.need)}>
          {[number, m.access_columnRole(), m.access_columnUnit()].join(m.records_pause())}
        </dd>
        <dt {...stylex.props(styles.needName)}>{m.office_mayBlank()}</dt>
        <dd {...stylex.props(styles.need)}>
          {[m.access_columnName(), m.access_columnUntil(), m.access_columnNote()].join(
            m.records_pause(),
          )}
        </dd>
      </dl>
    </section>
  )
}

export function ImportDialog({
  open,
  work,
  onClose,
}: {
  open: boolean
  work: Staff
  onClose: () => void
  onDeed: (deed: StaffDeed) => void
}) {
  const api = useApi(assessmentApi)
  const params = { batchId: work.batch.id }
  const said = useFault()
  const [file, setFile] = useState<{ readonly filename: string; readonly content: string } | null>(
    null,
  )
  const [which, setWhich] = useState<string | null>(null)
  const [skips, setSkips] = useState(false)
  const [most, setMost] = useState(SHOWN)
  const [problem, setProblem] = useState<string | null>(null)
  const read = useApiMutation({
    mutationFn: (sent: { readonly filename: string; readonly content: string }) =>
      api.assessment.previewAppointmentImport({ params, payload: sent }),
    onMutate: () => setProblem(null),
    onError: (error) => {
      setFile(null)
      setProblem(staffRefusal(error) ?? formatError(error))
    },
  })
  const bring = useApiMutation({
    mutationFn: (sent: { readonly filename: string; readonly content: string }) =>
      api.assessment.importAppointments({ params, payload: { ...sent, skipFaults: skips } }),
    onSuccess: ({ made }) => {
      toast.success(m.access_doneImport({ count: made }))
      onClose()
    },
    onError: (error) => setProblem(staffRefusal(error) ?? formatError(error)),
    onSettled: work.refresh,
  })
  const choose = async (chosen: File) => {
    if (chosen.size > MOST_BYTES) {
      setProblem(m.access_fileTooLarge())
      return
    }
    const next = { filename: chosen.name, content: await base64Of(chosen) }
    setFile(next)
    setWhich(null)
    setSkips(false)
    setMost(SHOWN)
    read.mutate(next)
  }
  const rows = file === null ? undefined : read.data?.rows
  const many = useMemo(() => {
    const count = { new: 0, standing: 0, fault: 0 }
    for (const { result } of rows ?? []) count[result] += 1
    return count
  }, [rows])
  // what is wrong is read first, whatever line it is on
  const ordered = useMemo(
    () =>
      (rows ?? []).toSorted(
        (one, other) =>
          Number(other.result === 'fault') - Number(one.result === 'fault') ||
          one.line - other.line,
      ),
    [rows],
  )
  const listed = ordered.filter(({ result }) => which === null || result === which)
  const ready = rows !== undefined && many.new > 0 && (many.fault === 0 || skips)
  return (
    <WorkWindow
      open={open}
      testId="staff-import"
      width="820px"
      title={m.access_importTitle()}
      about={null}
      onClose={onClose}
    >
      <div {...stylex.props(styles.body)}>
        {rows === undefined ? (
          <>
            <Templates work={work} />
            <section>
              <h3 {...stylex.props(styles.title)}>{m.access_uploadList()}</h3>
              <Dropzone
                accept={{ [XLSX]: ['.xlsx'], [CSV]: ['.csv'] }}
                maxFiles={1}
                multiple={false}
                disabled={read.isPending}
                onFiles={([chosen]) => chosen !== undefined && void choose(chosen)}
                onRejected={() => setProblem(m.access_refusedFile())}
                xstyle={styles.drop}
              >
                {read.isPending ? (
                  <span {...stylex.props(styles.sending)}>
                    <Spinner />
                    {m.office_importReading()}
                  </span>
                ) : (
                  <span>
                    <span {...stylex.props(styles.dropWords)}>{m.access_chooseFile()}</span>
                    <span {...stylex.props(styles.dropRule)}>{m.access_chooseFileSays()}</span>
                  </span>
                )}
              </Dropzone>
            </section>
          </>
        ) : (
          <>
            <div {...stylex.props(styles.file)}>
              <span {...stylex.props(styles.fileName)}>{file?.filename}</span>
              <span {...stylex.props(styles.quiet)}>{m.access_lines({ count: rows.length })}</span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setFile(null)
                  setProblem(null)
                  read.reset()
                }}
                className={stylex.props(styles.again).className}
              >
                {m.access_otherFile()}
              </Button>
            </div>
            <div {...stylex.props(styles.kinds)}>
              <KindKeys
                label={m.access_byResult()}
                kinds={[
                  { key: 'new', name: m.access_canGroup(), many: many.new },
                  { key: 'standing', name: m.access_sumStanding(), many: many.standing },
                  { key: 'fault', name: m.access_faults(), many: many.fault },
                ]}
                chosen={which}
                onChoose={setWhich}
              />
            </div>
            <div {...stylex.props(styles.tableRoom)}>
              <table data-testid="import-lines" {...stylex.props(styles.table)}>
                <colgroup>
                  <col {...stylex.props(styles.line)} />
                  <col {...stylex.props(styles.who)} />
                  <col {...stylex.props(styles.role)} />
                  <col />
                  <col {...stylex.props(styles.result)} />
                </colgroup>
                <thead>
                  <tr>
                    {[
                      m.access_columnLine(),
                      m.access_columnPerson(),
                      m.access_columnRole(),
                      m.access_columnUnit(),
                      m.access_columnResult(),
                    ].map((name) => (
                      <th key={name} scope="col" {...stylex.props(styles.head)}>
                        {name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {listed.slice(0, most).map((row) => (
                    <tr key={row.line} data-line={row.line} data-result={row.fault ?? row.result}>
                      <td {...stylex.props(styles.cell, styles.quiet)}>{row.line}</td>
                      <td {...stylex.props(styles.cell)}>
                        <span
                          {...stylex.props(styles.name, row.fault === 'no-person' && styles.due)}
                        >
                          {row.name === '' ? m.people_notFound() : row.name}
                        </span>
                        <span {...stylex.props(styles.number)}>{row.number}</span>
                      </td>
                      <td {...stylex.props(styles.cell, row.fault === 'no-role' && styles.due)}>
                        {row.role}
                      </td>
                      <td
                        {...stylex.props(
                          styles.cell,
                          (row.fault === 'no-unit' || row.fault === 'which-unit') && styles.due,
                        )}
                      >
                        {row.unit}
                      </td>
                      <td
                        {...stylex.props(
                          styles.cell,
                          row.result === 'fault'
                            ? styles.due
                            : row.result === 'new'
                              ? styles.gain
                              : styles.quiet,
                        )}
                      >
                        {row.fault !== null
                          ? said(row.fault)
                          : row.result === 'new'
                            ? m.access_canGroup()
                            : m.access_sumStanding()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {listed.length > most && (
              <div {...stylex.props(styles.more)}>
                <Button variant="outline" size="sm" onClick={() => setMost(most + SHOWN)}>
                  {m.access_moreItems({ count: listed.length - most })}
                </Button>
              </div>
            )}
          </>
        )}
        <Feedback message={problem} />
      </div>
      <div {...stylex.props(styles.foot)}>
        {many.fault > 0 && (
          <label {...stylex.props(styles.skip)}>
            <Checkbox checked={skips} onCheckedChange={(on) => setSkips(on === true)} />
            {m.access_skipFaults({ count: many.fault })}
          </label>
        )}
        <span {...stylex.props(styles.push)} />
        <Button variant="outline" onClick={onClose} className={stylex.props(styles.key).className}>
          {commonMessages.action_cancel()}
        </Button>
        <Button
          disabled={!ready || bring.isPending}
          onClick={() => file !== null && bring.mutate(file)}
          className={stylex.props(styles.key).className}
        >
          {many.new > 0
            ? m.access_actMany({ act: m.access_grantKey(), count: many.new })
            : m.access_grantKey()}
        </Button>
      </div>
    </WorkWindow>
  )
}
