import * as stylex from '@stylexjs/stylex'
import {
  ContentsGap,
  ContentsHead,
  ContentsHeading,
  ContentsLine,
  ContentsList,
} from '@qualy/ui/folio'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Stage } from './plan.ts'
import { StageDot, UnsavedDot } from './StageDot.tsx'
import { CHANGES, type StagesPlace } from './use-stages-place.ts'
import type { Stages } from './use-stages.ts'
import { useStageTimes } from './words.ts'
import * as m from '#messages'

const styles = stylex.create({
  heads: { fontSize: 12.5, color: tokens.mutedForeground },
  dot: { display: 'inline-flex', width: 20, verticalAlign: 1 },
})

/** every stage of the round in the order they run, with the day each begins */
export function StagesContents({ work, place }: { work: Stages; place: StagesPlace }) {
  const { stages, edits } = work
  const { day } = useStageTimes()
  const line = (stage: Stage) => (
    <ContentsLine
      key={stage.id}
      id={stage.id}
      name={
        <>
          <span {...stylex.props(styles.dot)}>
            <StageDot standing={stage.standing} />
          </span>
          {stage.name}
        </>
      }
      mark={edits.has(stage.id) ? <UnsavedDot /> : undefined}
      figure={stage.at === null ? undefined : day(stage.at)}
      quiet={stage.standing === 'over'}
      chosen={place.at === stage.id}
      onPick={() => place.go(stage.id)}
    />
  )
  const undated = stages.filter(({ standing }) => standing === 'undated')
  return (
    <>
      <ContentsHead
        title={m.phase_tab()}
        note={<span {...stylex.props(styles.heads)}>{m.stages_starts()}</span>}
      />
      <ContentsList label={m.phase_tab()}>
        <ContentsLine
          id="all"
          name={m.stages_all()}
          figure={String(stages.length)}
          chosen={place.at === ''}
          tall
          strong
          onPick={() => place.go('')}
        />
        <ContentsLine
          id={CHANGES}
          name={m.settings_changes()}
          chosen={place.at === CHANGES}
          onPick={() => place.go(CHANGES)}
        />
        <ContentsGap />
        {stages.filter(({ standing }) => standing !== 'undated').map(line)}
        {undated.length > 0 && <ContentsHeading>{m.stages_undated()}</ContentsHeading>}
        {undated.map(line)}
      </ContentsList>
    </>
  )
}
