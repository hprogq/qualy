import * as stylex from '@stylexjs/stylex'
import { deviceWords } from '@qualy/auth-contract/user-agent'
import { AtWidth } from '@qualy/ui/at-width'
import { HandLine } from '@qualy/ui/folio'
import { Status } from '@qualy/ui/screen'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '@qualy/web-runtime/when'
import { PlainTable } from '@qualy/web-table/plain-table'
import { WaitingPlain } from '@qualy/web-table/waiting'
import { type Attempt, attemptWords, doorOf } from './attempts.ts'
import * as m from '#messages'

// Every attempt to come in as somebody, a line to each: when, whether it
// succeeded, through which way, and from what.

const styles = stylex.create({
  quiet: { color: tokens.mutedForeground },
  soft: { color: tokens.surfaceMutedForeground },
  bad: { color: tokens.warningForeground },
  cut: { display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
})

const columnsOf = () => [
  { key: 'at', name: m.signIns_time(), width: 158 },
  { key: 'ended', name: m.signIns_outcome(), width: 96 },
  { key: 'door', name: m.loginMethods_title(), width: 160 },
  { key: 'device', name: m.signIns_device() },
  { key: 'ip', name: m.signIns_ip(), width: 148 },
]

function Ended({ attempt }: { attempt: Attempt }) {
  if (attempt.current) return <Status tone="ok">{m.signIns_thisSession()}</Status>
  return (
    <span {...stylex.props(attempt.outcome === 'success' ? styles.quiet : styles.bad)}>
      {attemptWords(attempt.outcome)}
    </span>
  )
}

export function AttemptsOutline() {
  return <WaitingPlain columns={columnsOf()} />
}

export function AttemptsTable({
  rows,
  stale = false,
}: {
  rows: readonly Attempt[]
  /** they are of the page before, while the next is on its way */
  stale?: boolean
}) {
  const when = useWhen()
  const device = ({ userAgent }: Attempt) => deviceWords(userAgent) ?? m.sessions_unknownDevice()
  return (
    <>
      <AtWidth from={768}>
        <PlainTable
          label={m.activity_signIns()}
          width={640}
          rows={rows}
          rowKey={({ id }) => id}
          stale={stale}
          columns={columnsOf()}
          cell={(attempt, column) => {
            switch (column) {
              case 'at':
                return when.lately(Date.parse(attempt.occurredAt))
              case 'ended':
                return <Ended attempt={attempt} />
              case 'door':
                return <span {...stylex.props(styles.cut)}>{doorOf(attempt)}</span>
              case 'device':
                return (
                  <span
                    title={attempt.userAgent ?? undefined}
                    {...stylex.props(styles.cut, styles.soft)}
                  >
                    {device(attempt)}
                  </span>
                )
              default:
                return <span {...stylex.props(styles.soft)}>{attempt.clientIp}</span>
            }
          }}
        />
      </AtWidth>
      <AtWidth below={768}>
        {rows.map((attempt) => (
          <HandLine
            key={attempt.id}
            name={doorOf(attempt)}
            under={device(attempt)}
            end={
              <>
                {when.lately(Date.parse(attempt.occurredAt))}
                <br />
                <Ended attempt={attempt} />
              </>
            }
          />
        ))}
      </AtWidth>
    </>
  )
}
