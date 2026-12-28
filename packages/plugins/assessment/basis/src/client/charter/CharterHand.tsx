import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import {
  FactList,
  Folio,
  FolioBody,
  FolioFoot,
  FolioLevel,
  FolioLine,
  FolioRise,
  FolioSheet,
  FolioTabs,
  FootSpace,
  type WayBack,
} from '@qualy/ui/folio'
import { Tabs } from '@qualy/ui/tabs'
import { Seek } from '@qualy/web-table/seek'
import type { Charter, Clause, Content, PageOfPaper } from '../api.ts'
import type { RailLine } from './CharterRail.tsx'
import { ClauseText } from '../kit/ClauseText.tsx'
import { type Chapter, sectionName } from './clause-names.ts'
import { ClauseList } from './ClauseList.tsx'
import { type Box, boxOf, pagesOfClause, ratioOf } from './paper-places.ts'
import { type Mark, PaperPage, PaperPart } from './PaperPage.tsx'
import type { View } from './place.ts'
import { pictureUrl } from './use-paper.ts'
import * as m from '#messages'

// A charter in the hand: its clauses, and where each stands in the file from
// below. What could not be read for sure is put right here as well; what is
// drawn over the whole width of a desk - the versions, the cutting of clauses -
// is left to one.

const styles = stylex.create({
  seek: { padding: '14px 16px 4px' },
  gap: { height: 18 },
  read: { display: 'grid', gap: 12, fontSize: 15, lineHeight: '24px' },
  number: { fontWeight: 600 },
  whole: { display: 'contents' },
  acts: { display: 'flex', paddingBlockStart: { default: 18, ':empty': 0 } },
})

const NAME: Partial<Readonly<Record<View, () => string>>> = {
  proof: m.view_proof,
  text: m.view_text,
}

export function CharterHand({
  charter,
  content,
  state,
  view,
  entries,
  names,
  chapters,
  chosen,
  pages,
  marks,
  facts,
  more,
  publishKey,
  blocked,
  working,
  arriving,
  acts,
  proof,
  page,
  pageKeys,
  onView,
  onPick,
  onPage,
  back,
}: {
  readonly charter: Charter
  readonly content: Content
  readonly state: string
  readonly view: View
  readonly entries: readonly RailLine[]
  readonly names: ReadonlyMap<string, string>
  readonly chapters: readonly Chapter[]
  readonly chosen: Clause | undefined
  readonly pages: ReadonlyMap<number, PageOfPaper>
  readonly marks: (page: number) => readonly Mark[]
  readonly facts: readonly (readonly [string, ReactNode])[]
  readonly more: ReactNode
  readonly publishKey: ReactNode
  /** what is left to be done before it can be published */
  readonly blocked: string | undefined
  readonly working: boolean
  /** what there is to say of it for as long as nobody can read it */
  readonly arriving: ReactNode
  /** what may be done with the clause that is open */
  readonly acts: ReactNode
  /** the place at hand, and all of them */
  readonly proof: ReactNode
  /** a page opened by itself, to be held against what was read on it */
  readonly page: number | null
  readonly pageKeys: (page: number) => ReactNode
  readonly onView: (view: View) => void
  readonly onPick: (clause: Clause | null) => void
  readonly onPage: (page: number | null) => void
  readonly back: WayBack
}) {
  const [find, setFind] = useState('')
  const { edition } = content
  const tabs = entries.flatMap(({ at, count, due }) => {
    const name = at === 'sharing' ? undefined : NAME[at]
    return name === undefined || at === 'sharing'
      ? []
      : [{ value: at, name: name(), count, due: due === true }]
  })
  const whole = content.pages.find(({ number }) => number === page)
  const [first] = chosen === undefined ? [] : pagesOfClause(chosen)
  const of = content.pages.find(({ number }) => number === first)
  const box =
    chosen === undefined || first === undefined ? null : boxOf(pages.get(first), chosen.lines)
  const part: Box | null =
    box === null
      ? null
      : [0, Math.max(0, box[1] - 24), 1000, Math.min(1000, Math.max(box[3] + 24, box[1] + 120))]
  const list = (
    <>
      <div {...stylex.props(styles.seek)}>
        <Seek whole label={m.clause_search()} sought={find} onSeek={setFind} />
      </div>
      <ClauseList
        chapters={chapters}
        names={names}
        chosen={null}
        find={find}
        paged={edition.paged === true}
        onPick={onPick}
      />
    </>
  )
  return (
    <Folio label={edition.title} opened="">
      <FolioSheet
        level={
          <FolioLevel
            name={edition.title}
            crumb={[state, edition.code].filter((one) => one !== null).join(m.words_and())}
            back={back}
            keys={more}
          />
        }
      >
        {tabs.length > 1 ? (
          <Tabs
            value={view === 'proof' ? 'proof' : 'text'}
            onValueChange={(value) => onView(value === 'proof' ? 'proof' : 'text')}
            className={stylex.props(styles.whole).className}
          >
            <FolioLine>
              <FolioTabs label={edition.title} tabs={tabs} chosen={view} />
            </FolioLine>
            <FolioBody>{view === 'proof' ? proof : list}</FolioBody>
          </Tabs>
        ) : (
          <FolioBody>{arriving ?? list}</FolioBody>
        )}
        {working && (
          <FolioFoot acting label={m.act_publish()}>
            <FootSpace>{blocked}</FootSpace>
            {publishKey}
          </FolioFoot>
        )}
      </FolioSheet>
      <FolioRise
        open={whole !== undefined}
        title={whole === undefined ? '' : m.page_name({ page: whole.number })}
        onClose={() => onPage(null)}
        foot={whole === undefined ? undefined : pageKeys(whole.number)}
      >
        {whole !== undefined && (
          <>
            <PaperPage
              number={whole.number}
              width={whole.width}
              height={whole.height}
              src={pictureUrl({ charterId: charter.id, editionId: edition.id }, whole.number)}
              marks={marks(whole.number)}
            />
            <div {...stylex.props(styles.gap)} />
            <div {...stylex.props(styles.read)}>
              {content.clauses
                .filter((clause) => pagesOfClause(clause).includes(whole.number))
                .map((clause) => (
                  <div key={clause.id}>
                    <span {...stylex.props(styles.number)}>
                      {clause.kind === 'section' ? sectionName(clause) : names.get(clause.id)}
                    </span>
                    <ClauseText body={clause.body} />
                  </div>
                ))}
            </div>
          </>
        )}
      </FolioRise>
      <FolioRise
        short
        open={chosen !== undefined && view !== 'proof'}
        title={chosen === undefined ? '' : (names.get(chosen.id) ?? '')}
        note={
          edition.paged === true && first !== undefined ? m.page_name({ page: first }) : undefined
        }
        onClose={() => onPick(null)}
      >
        {of !== undefined && part !== null && edition.paged === true && (
          <PaperPart
            src={pictureUrl({ charterId: charter.id, editionId: edition.id }, of.number, '2400')}
            at={part}
            ratio={ratioOf(of)}
            marks={marks(of.number)}
          />
        )}
        <div {...stylex.props(styles.gap)} />
        <FactList
          of={[
            chosen !== undefined && chosen.topic !== '' && [m.clause_topic(), chosen.topic],
            chosen !== undefined && [
              m.view_uses(),
              chosen.uses === 0 ? m.clause_noUses() : m.clause_uses({ count: chosen.uses }),
            ],
            ...facts,
          ]}
        />
        <div {...stylex.props(styles.acts)}>{acts}</div>
      </FolioRise>
    </Folio>
  )
}
