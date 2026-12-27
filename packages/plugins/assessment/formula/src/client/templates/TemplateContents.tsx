import {
  ContentsGap,
  ContentsHead,
  ContentsLine,
  ContentsList,
  ContentsWaits,
} from '@qualy/ui/folio'
import type { FormulaTemplate } from '../../api.ts'
import * as m from '#messages'

/** the formulas others offer by name, each with who offers it */
export function TemplateContents({
  offered,
  total,
  chosen,
  onPick,
}: {
  /** missing for as long as they are on their way */
  readonly offered: readonly FormulaTemplate[] | undefined
  readonly total: number | undefined
  /** the formula that is open, whichever version of it; empty for all of them */
  readonly chosen: string
  readonly onPick: (versionId: string) => void
}) {
  return (
    <>
      <ContentsHead title={m.templates_title()} note={m.templates_author()} />
      <ContentsList label={m.templates_title()}>
        <ContentsLine
          id="all"
          name={m.templates_all()}
          {...(total === undefined ? {} : { figure: total })}
          chosen={chosen === ''}
          tall
          onPick={() => onPick('')}
        />
        <ContentsGap />
        {offered === undefined && <ContentsWaits />}
        {offered?.map((one) => (
          <ContentsLine
            key={one.functionId}
            id={one.functionId}
            name={one.functionName}
            {...(one.authorName === null ? {} : { figure: one.authorName })}
            chosen={chosen === one.functionId}
            onPick={() => onPick(one.versionId)}
          />
        ))}
      </ContentsList>
    </>
  )
}
