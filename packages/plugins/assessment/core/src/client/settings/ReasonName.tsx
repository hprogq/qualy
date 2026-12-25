import { cloneElement, useState, type ReactElement } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PlusIcon } from 'lucide-react'
import * as commonMessages from '@qualy/web-i18n/messages'
import { Field } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { FolioRise } from '@qualy/ui/folio'
import { Input } from '@qualy/ui/input'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@qualy/ui/popover'
import { useIsBelow } from '@qualy/ui/use-mobile'
import {
  type BatchSettingsDto,
  type ReasonAct,
  type ReasonRowDto,
  reasonRefusal,
  useReasons,
} from './use-reasons.ts'
import * as m from '#messages'

// Naming a reason: a new one, or one nobody has used yet by another name.
//
// Asked beside the key that asks for it, so the list stays where it was; on a
// phone it comes from below, over the list, where the keyboard leaves room.

/** the longest a reason may be, which is what a review records of it */
const MOST = 100

const styles = stylex.create({
  form: { display: 'flex', flexDirection: 'column', gap: 12 },
  foot: { display: 'flex', justifyContent: 'flex-end', gap: 8 },
  wide: { width: '100%', height: 48 },
})

const heading = (act: ReasonAct, renaming: boolean): string =>
  renaming
    ? m.settings_reasonRename()
    : act === 'reject'
      ? m.settings_reasonAddReject()
      : m.settings_reasonAddEscalate()

function useNaming(
  batchId: string,
  act: ReasonAct,
  rows: readonly ReasonRowDto[],
  renamed: ReasonRowDto | null,
  onDone: () => void,
) {
  const { add, change } = useReasons(batchId)
  const [typed, setTyped] = useState(renamed?.label ?? '')
  const [refused, setRefused] = useState<string | null>(null)
  const label = typed.trim().replace(/\s+/gu, ' ')
  const taken = rows.some((row) => row.id !== renamed?.id && row.label === label)
  const same = renamed !== null && label === renamed.label
  const busy = add.isPending || change.isPending
  const settled = {
    onSuccess: onDone,
    onError: (error: Parameters<typeof reasonRefusal>[0]) => setRefused(reasonRefusal(error)),
  }
  return {
    typed,
    type: (next: string) => {
      setRefused(null)
      setTyped(next)
    },
    wrong: refused ?? (taken ? m.settings_reasonTaken() : undefined),
    off: label === '' || taken || busy,
    save: () => {
      if (label === '' || taken || busy) return
      if (same) onDone()
      else if (renamed === null) add.mutate({ act, label }, settled)
      else change.mutate({ reasonId: renamed.id, label }, settled)
    },
  }
}

function NameField({ naming }: { naming: ReturnType<typeof useNaming> }) {
  return (
    <Field label={m.settings_reasonName()} hideLabel error={naming.wrong}>
      {(id, control) => (
        <Input
          id={id}
          {...control}
          value={naming.typed}
          maxLength={MOST}
          autoFocus
          autofill={false}
          placeholder={m.settings_reasonName()}
          onChange={(event) => naming.type(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
            event.preventDefault()
            naming.save()
          }}
        />
      )}
    </Field>
  )
}

export function ReasonName({
  batchId,
  act,
  rows,
  renamed = null,
  children,
}: {
  batchId: string
  act: ReasonAct
  rows: BatchSettingsDto['reasons']['reject']
  /** the reason being called something else; none while one is added */
  renamed?: ReasonRowDto | null
  /** the key that opens it */
  children: ReactElement<{ onClick?: () => void }>
}) {
  const phone = useIsBelow(768)
  const [open, setOpen] = useState(false)
  const shut = () => setOpen(false)
  const asked = { batchId, act, rows, renamed, onDone: shut }
  if (phone) {
    return (
      <>
        {cloneElement(children, { onClick: () => setOpen(true) })}
        <RiseForm open={open} {...asked} />
      </>
    )
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="end" width={320} aria-label={heading(act, renamed !== null)}>
        {open && <PopoverForm {...asked} />}
      </PopoverContent>
    </Popover>
  )
}

interface Asked {
  batchId: string
  act: ReasonAct
  rows: readonly ReasonRowDto[]
  renamed: ReasonRowDto | null
  onDone: () => void
}

function PopoverForm({ batchId, act, rows, renamed, onDone }: Asked) {
  const naming = useNaming(batchId, act, rows, renamed, onDone)
  return (
    <div {...stylex.props(styles.form)}>
      <PopoverTitle>{heading(act, renamed !== null)}</PopoverTitle>
      <NameField naming={naming} />
      <div {...stylex.props(styles.foot)}>
        <Button variant="outline" size="sm" onClick={onDone}>
          {commonMessages.action_cancel()}
        </Button>
        <Button size="sm" disabled={naming.off} onClick={naming.save}>
          {m.plan_saveShort()}
        </Button>
      </div>
    </div>
  )
}

function RiseForm({ open, ...asked }: Asked & { open: boolean }) {
  return (
    <FolioRise
      open={open}
      short
      title={heading(asked.act, asked.renamed !== null)}
      onClose={asked.onDone}
    >
      {open && <RiseFields {...asked} />}
    </FolioRise>
  )
}

function RiseFields({ batchId, act, rows, renamed, onDone }: Asked) {
  const naming = useNaming(batchId, act, rows, renamed, onDone)
  return (
    <div {...stylex.props(styles.form)}>
      <NameField naming={naming} />
      <Button
        disabled={naming.off}
        onClick={naming.save}
        className={stylex.props(styles.wide).className}
      >
        {m.plan_saveShort()}
      </Button>
    </div>
  )
}

/** the key that adds one: at the head of the list, or across the foot of a phone's sheet */
export function AddReason({
  batchId,
  act,
  rows,
  wide = false,
}: {
  batchId: string
  act: ReasonAct
  rows: BatchSettingsDto['reasons']['reject']
  wide?: boolean
}) {
  return (
    <ReasonName batchId={batchId} act={act} rows={rows}>
      <Button className={wide ? stylex.props(styles.wide).className : undefined}>
        {!wide && <PlusIcon aria-hidden />}
        {wide ? heading(act, false) : m.settings_reasonAdd()}
      </Button>
    </ReasonName>
  )
}
