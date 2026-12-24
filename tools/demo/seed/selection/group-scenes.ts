import { SCRIPTED_ASKS } from '../asks.ts'
import type { Acts } from './acts.ts'
import type { SelectionSetting } from './setting.ts'

// The working group's desk, and the round that stops where nobody was
// appointed.

export const playWorkingGroup = (setting: SelectionSetting, acts: Acts) => {
  const { assessment, t, lead, ago, bigData, others } = setting
  const {
    desk,
    scene,
    reviewing,
    decideAs,
    passStep,
    askAs,
    answerAs,
    reviseAs,
    fileFor,
    papersOf,
    held,
    one,
  } = acts

  // the working group's desk
  const [a1, a2, a3, a4, a5] = others
  if (a1 !== undefined) {
    scene(ago(15, '21:00'), () =>
      fileFor(
        held,
        'a1',
        a1,
        'competition',
        {
          name: '中国国际大学生创新大赛',
          term: '25-26-1',
          level: 'provincial',
          rank: 1,
          team: true,
        },
        'competition-6',
        '获奖证书.jpg',
      ),
    )
    scene(ago(14, '10:00'), () =>
      decideAs(one('a1'), desk, {
        decision: 'reject',
        reason: '证明材料无法清晰辨识',
        comment: '证书照片反光，获奖等级看不清，请重新上传',
      }),
    )
    scene(ago(13, '20:00'), () =>
      reviseAs(one('a1'), '已重新拍摄证书', { replace: 'competition-1' }),
    )
    scene(ago(9, '14:00'), () => passStep(one('a1'), 'counsellor'))
    scene(ago(8, '10:00'), () => askAs(one('a1'), desk))
    scene(ago(7, '20:00'), () => answerAs(one('a1')))
    scene(ago(6, '11:00'), () =>
      decideAs(one('a1'), desk, {
        decision: 'escalate',
        reason: '材料真实性存疑',
        comment: '补充的获奖名单只列队伍编号，无法确认该生为队员，请工作组核实',
      }),
    )
  }
  if (a2 !== undefined) {
    scene(ago(15, '20:30'), () =>
      fileFor(
        held,
        'a2',
        a2,
        'research',
        {
          title: '基于知识图谱的古籍文字识别分析方法',
          term: '25-26-1',
          kind: 'project_university',
          role: 'lead',
          source: '大学生创新创业训练计划',
        },
        'research-1',
        '立项通知书.jpg',
      ),
    )
    scene(ago(13, '15:00'), () => decideAs(one('a2'), desk, { decision: 'approve' }))
    if (reviewing) {
      scene(ago(3, '10:00'), () =>
        assessment.reopenEntry(
          t,
          one('a2').entryId,
          {
            reason:
              '核查发现该成果与该生上一学期推免材料中的项目为同一课题，请工作组核定是否重复计分',
          },
          desk,
        ),
      )
    }
  }
  if (a3 !== undefined) {
    scene(ago(14, '21:00'), () =>
      fileFor(
        held,
        'a3',
        a3,
        'competition',
        {
          name: '省大学生人工智能挑战赛',
          term: '25-26-2',
          level: 'provincial',
          rank: 1,
          team: false,
        },
        SCRIPTED_ASKS.officialList.on,
        '获奖证书.jpg',
      ),
    )
    scene(ago(9, '09:30'), () => passStep(one('a3'), 'counsellor'))
    scene(ago(8, '11:00'), () =>
      decideAs(one('a3'), desk, {
        decision: 'escalate',
        reason: '材料真实性存疑',
        comment: '竞赛官网公示的获奖名单里查不到该生，请工作组核实',
      }),
    )
    scene(ago(5, '15:00'), () => askAs(one('a3'), lead, SCRIPTED_ASKS.officialList.ask))
  }
  if (a4 !== undefined) {
    scene(ago(14, '21:40'), () =>
      fileFor(
        held,
        'a4',
        a4,
        'competition',
        {
          name: '全国大学生电子商务“创新、创意及创业”挑战赛',
          term: '25-26-2',
          level: 'provincial',
          rank: 1,
          team: true,
        },
        'competition-1',
        '获奖证书.jpg',
      ),
    )
    scene(ago(9, '10:00'), () => passStep(one('a4'), 'counsellor'))
    scene(ago(8, '15:00'), () =>
      decideAs(one('a4'), desk, {
        decision: 'escalate',
        reason: '认定标准存在争议',
        comment: '团体项目的名次折算方式不明确，请工作组核定',
      }),
    )
    scene(ago(7, '10:00'), () => decideAs(one('a4'), lead, { decision: 'approve' }))
  }
  // the counsellor's desk: a transcript back with the stamped page it lacked
  if (a5 !== undefined) {
    scene(ago(4, '11:00'), () => askAs(papersOf(a5, 'transcript'), desk))
    scene(ago(3, '20:00'), () => answerAs(papersOf(a5, 'transcript')))
  }
  // The lead's alert panel: a big data award sent in before the route
  // change, still with the counsellor when it came. The step the change
  // puts first asks for a major reviewer big data never had, so the round
  // stops there and waits for an appointment.
  if (bigData !== undefined) {
    scene(ago(12, '21:10'), () =>
      fileFor(
        held,
        'big-data',
        bigData,
        'competition',
        {
          name: '省大学生大数据挑战赛',
          term: '25-26-1',
          level: 'provincial',
          rank: 1,
          team: true,
        },
        'competition-1',
        '获奖证书.jpg',
      ),
    )
  }
}
