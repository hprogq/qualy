import { useList } from '@qualy/web-i18n'
import { SheetNotice } from '../claims/sheet/SheetNotice.tsx'
import { type HistoryDto, latestRoundOf } from '../claims/sheet/trail.ts'
import { stepWord } from '../claims/words.ts'
import { StuckNotice } from '../round-claims/StuckNotice.tsx'
import type { RecordDto } from './use-office.ts'
import * as m from '#messages'

/** what became of a record since it was made, where anything did */
export function RecordNotice({
  record,
  history,
}: {
  record: RecordDto
  history: HistoryDto | undefined
}) {
  const listed = useList()
  const round = history === undefined ? undefined : latestRoundOf(history)
  switch (record.state) {
    case 'stuck':
      return <StuckNotice step={record.step === null ? null : stepWord(record.step, listed)} />
    case 'review':
    case 'owner':
      // what was determined holds until somebody determines otherwise
      return (
        <SheetNotice
          kind="contested"
          head={round?.origin === 'reopen' ? m.office_noticeReopened() : m.office_noticeContested()}
          at={round?.submittedAt ?? null}
          says={[
            record.state === 'owner' ? m.office_waitsMaterials() : null,
            m.office_holdsMeanwhile(),
          ]}
        />
      )
    case 'refused':
      return (
        <SheetNotice
          kind="refused"
          head={m.office_stateOverturned()}
          at={record.decidedAt}
          says={[record.reason, m.office_countsNot()]}
        />
      )
    case 'gone': {
      const back = history?.events.findLast(({ kind }) => kind === 'voided-by-staff')
      return (
        <SheetNotice
          kind="revoked"
          head={m.office_stateRevoked()}
          at={back?.at ?? null}
          says={[back?.reason ?? null, m.office_countsNot()]}
        />
      )
    }
    default:
      return null
  }
}
