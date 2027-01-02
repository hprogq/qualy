// The proof pictures of the demonstration, as the HTML they are drawn from.
// tools/demo/render-assets.ts turns each into a file. The ones without a date
// are the same every time, and are committed under tools/demo/assets; the ones
// with one (`DATED`) are drawn for the day the demonstration is made.
//
// A claim needs something attached, and real certificates carry real names,
// numbers and seals. These are drawn from HTML instead: a certificate, a
// participation note, a volunteering record, a score report - each with a
// made-up seal and a watermark saying what it is. None names a person, so
// the same image can stand behind any claim of its kind. The ones every term
// shares carry no date either: a certificate dated after the term it is
// filed in, or before it, would contradict the claim it backs. A picture one
// episode or scene cites alone is dated to fit that one claim.

import { CALENDAR, daysFrom, HELD_LAST_SEMESTER, inCharacters, SERVED_ON } from './calendar.ts'
import { SECONDARY_ACTIVITIES, type SecondaryActivity } from './seed/secondary-activities.ts'

// the days that are written on them (calendar.ts): papers signed for the
// selection, service of the first semester and of the fifth
const SIGNED = daysFrom(CALENDAR.today, -20)
const FIRST_SERVICE = daysFrom(CALENDAR.first.material.start, 78)
const LATER_SERVICE = daysFrom(CALENDAR.of('25-26-1').material.start, 47)
const yearOf = (index: number) => `${CALENDAR.cohort + index}-${CALENDAR.cohort + index + 1}`

const seal = (text: string) => `
<svg class="seal" viewBox="0 0 200 200" width="150" height="150">
  <circle cx="100" cy="100" r="92" fill="none" stroke="#d0342c" stroke-width="6"/>
  <defs><path id="arc" d="M 30 105 A 70 70 0 1 1 170 105"/></defs>
  <text font-size="22" fill="#d0342c" font-weight="700" letter-spacing="3">
    <textPath href="#arc" startOffset="50%" text-anchor="middle">${text}</textPath>
  </text>
  <text x="100" y="118" font-size="44" fill="#d0342c" text-anchor="middle">★</text>
  <text x="100" y="160" font-size="18" fill="#d0342c" text-anchor="middle">演示专用章</text>
</svg>`

const page = (body: string, tone: string) => `<!doctype html>
<html><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0; }
  body { width: 960px; height: 680px; font-family: 'PingFang SC', 'Songti SC', serif; background: ${tone}; }
  .frame { position: absolute; inset: 22px; border: 10px double #b8872b; padding: 56px 72px; }
  h1 { text-align: center; font-size: 56px; letter-spacing: 18px; color: #9b1c1c; margin-bottom: 34px; }
  p { font-size: 25px; line-height: 1.9; color: #222; text-indent: 2em; }
  .sign { position: absolute; right: 90px; bottom: 70px; text-align: center; font-size: 22px; color: #333; line-height: 1.7; }
  .seal { position: absolute; right: 120px; bottom: 58px; opacity: 0.85; }
  .mark { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
          font-size: 68px; color: rgba(160, 160, 160, 0.28); transform: rotate(-24deg); font-weight: 700;
          letter-spacing: 12px; pointer-events: none; }
  table { border-collapse: collapse; width: 100%; font-size: 21px; }
  td, th { border: 1px solid #999; padding: 9px 12px; text-align: left; }
  th { background: #eef1f6; }
  .plain { position: absolute; inset: 0; padding: 48px 56px; background: #fff; }
  .plain h2 { font-size: 30px; margin-bottom: 22px; color: #1d3a6e; }
  .bar { height: 10px; background: linear-gradient(90deg, #2b59c3, #6d8fe0); margin-bottom: 30px; }
</style></head><body>${body}<div class="mark">演示材料 · 非真实证明</div></body></html>`

const certificateBody = (title: string, text: string, issuer: string, date?: string) =>
  `<div class="frame"><h1>${title}</h1><p>${text}</p>
   <div class="sign">${issuer}${date === undefined ? '' : `<br/>${date}`}</div>${seal(issuer.slice(0, 10))}</div>`

/** a certificate; `date` only on one a single claim cites */
const certificate = (
  title: string,
  text: string,
  issuer: string,
  date?: string,
  tone = '#fbf6ea',
) => page(certificateBody(title, text, issuer, date), tone)

/** a phone photo of a certificate, out of focus */
const blurred = (title: string, text: string, issuer: string, tone = '#fbf6ea') =>
  page(
    `<div style="position:absolute;inset:0;filter:blur(3.4px)">${certificateBody(title, text, issuer)}</div>`,
    tone,
  )

/** a phone photo of a certificate, with the lamp's glare across what it awards */
const glared = (title: string, text: string, issuer: string, tone = '#fbf6ea') =>
  page(
    `${certificateBody(title, text, issuer)}
     <div style="position:absolute;left:150px;top:150px;width:760px;height:190px;
                 background:radial-gradient(ellipse at 62% 50%, rgba(255,255,255,0.98) 38%, rgba(255,255,255,0) 72%)"></div>`,
    tone,
  )

const table = (
  heading: string,
  head: readonly string[],
  rows: readonly (readonly string[])[],
  note: string,
) =>
  page(
    `<div class="plain"><div class="bar"></div><h2>${heading}</h2>
     <table><tr>${head.map((cell) => `<th>${cell}</th>`).join('')}</tr>
     ${rows.map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join('')}</tr>`).join('')}</table>
     <p style="margin-top:26px;font-size:19px;color:#555;text-indent:0">${note}</p></div>`,
    '#fff',
  )

/** a signature: a stroke of ink, never a name */
const scrawl = `<svg width="150" height="44" viewBox="0 0 150 44" style="vertical-align:middle">
  <path d="M4 30 C 14 6, 24 40, 34 20 S 52 8, 58 28 S 78 38, 86 16 S 104 30, 112 22 S 134 12, 146 18"
        fill="none" stroke="#1f2f6b" stroke-width="2.6" stroke-linecap="round"/></svg>`

/**
 * A form an applicant fills in: rows of what it asks, a statement, and a line
 * for each person who signs it, signed or left blank.
 */
const form = (
  title: string,
  rows: readonly (readonly [string, string])[],
  statement: string,
  signatures: readonly { readonly who: string; readonly signed: boolean }[],
) =>
  page(
    `<div class="plain"><div class="bar"></div><h2>${title}</h2>
     <table>${rows.map(([label, value]) => `<tr><th style="width:32%">${label}</th><td>${value}</td></tr>`).join('')}</table>
     <p style="margin-top:26px;font-size:21px;text-indent:0">${statement}</p>
     <div class="sign">${signatures
       .map(({ who, signed }) => `${who}：${signed ? scrawl : '________'}`)
       .join('<br/>')}<br/>${inCharacters(SIGNED)}</div></div>`,
    '#fff',
  )

/** a CET-4 score report, whole */
const cet4Report = (total: string, listening: string, reading: string, writing: string) =>
  table(
    '全国大学英语等级考试 成绩报告（示例）',
    ['考试科目', '总分', '听力', '阅读', '写作和翻译'],
    [['英语四级', total, listening, reading, writing]],
    '本截图仅用于系统演示，成绩与任何个人无关。',
  )

/** the transcript, with the registry's stamp or without it */
const transcript = (stamped: boolean) =>
  page(
    `<div class="plain"><div class="bar"></div><h2>学生成绩单（前三学年，节选）</h2>
     <table><tr><th>学年</th><th>课程</th><th>学分</th><th>成绩</th></tr>
     <tr><td>${yearOf(0)}</td><td>高等数学</td><td>5</td><td>91</td></tr>
     <tr><td>${yearOf(0)}</td><td>程序设计基础</td><td>4</td><td>95</td></tr>
     <tr><td>${yearOf(1)}</td><td>数据结构</td><td>4</td><td>93</td></tr>
     <tr><td>${yearOf(2)}</td><td>操作系统</td><td>4</td><td>89</td></tr></table>
     <p style="margin-top:26px;font-size:19px;color:#555;text-indent:0">教务处盖章后有效，本页为演示用截图。</p>
     ${stamped ? seal('大连外国语大学教务处') : ''}</div>`,
    '#fff',
  )

const secondaryProof = (activity: SecondaryActivity) => {
  if (activity.kind === 'competition') {
    return certificate(
      '获奖证明',
      `大连外国语大学英语学院参赛同学在${activity.name}中获得${activity.award}，特发此证。`,
      '赛事组委会（演示）',
    )
  }
  if (activity.kind === 'service') {
    return certificate(
      '服务参与证明',
      `兹证明大连外国语大学英语学院该同学参加${activity.name}，已完成本次志愿服务，参与情况经项目负责人核实。`,
      '活动服务单位（演示）',
      undefined,
      '#f4f7fd',
    )
  }
  return certificate(
    '参与证明',
    `兹证明该同学参加大连外国语大学英语学院组织的${activity.name}，全程认真参与，已完成本次活动任务。`,
    '大连外国语大学英语学院',
  )
}

const secondarySupplement = (activity: SecondaryActivity) => {
  if (activity.kind === 'competition') {
    return table(
      `${activity.name}获奖名单`,
      ['序号', '学院', '参赛记录', '奖项'],
      [
        ['1', '英语学院', 'DEMO-EN-001', activity.award!],
        ['2', '英语学院', 'DEMO-EN-002', activity.award!],
      ],
      '赛事组委会公布的获奖名单节选。参赛记录均为演示编号，不对应真实个人。',
    )
  }
  if (activity.kind === 'service') {
    return certificate(
      '实践鉴定意见',
      `大连外国语大学英语学院该同学参加${activity.name}。具体职责为${activity.work}。以上服务内容经现场负责人核实，任务完成情况良好，予以确认。`,
      '活动服务单位（演示）',
      undefined,
      '#f4f7fd',
    )
  }
  return table(
    `${activity.name}活动通知`,
    ['适用学院', '活动要求', '参与认定依据'],
    [['英语学院', activity.work, '完整参加活动，提交参与证明与活动签到记录']],
    `大连外国语大学英语学院关于${activity.name}的通知。按照学院公布的项目规则认定本次参与情况。`,
  )
}

export const PICTURES: Readonly<Record<string, string>> = {
  ...Object.fromEntries(
    SECONDARY_ACTIVITIES.flatMap((group) =>
      group.activities.flatMap((activity) => [
        [activity.proof, secondaryProof(activity)],
        [activity.ask.asset, secondarySupplement(activity)],
      ]),
    ),
  ),
  'live-service-hours': table(
    '志愿服务平台时长记录',
    ['服务项目', '服务日期', '时段', '累计时长'],
    [['图书馆志愿服务', SERVED_ON, '09:00–12:00 / 14:00–17:00', '6 小时']],
    '服务地点：大连外国语大学图书馆。平台已记录签到与签退，本页为服务时长记录。',
  ),
  'live-service-confirmation': certificate(
    '志愿服务证明',
    `兹证明该同学于 ${SERVED_ON} 参加图书馆志愿服务，累计服务 6 小时，全程按时签到与签退，特此证明。`,
    '大连外国语大学图书馆',
    daysFrom(SERVED_ON, 1),
    '#f4f7fd',
  ),
  'live-service-duty': certificate(
    '服务鉴定意见',
    `该同学于 ${SERVED_ON} 参加图书馆志愿服务，累计服务 6 小时。具体职责包括：协助图书分类与归架，引导读者使用自助借还设备，整理阅览区并维护现场秩序。以上服务内容经现场负责人核实，履职认真，予以确认。`,
    '大连外国语大学图书馆',
    daysFrom(SERVED_ON, 2),
    '#f4f7fd',
  ),
  'campus-1': certificate(
    '参与证明',
    '兹证明该同学参加由大连外国语大学组织的校园文化活动，全程认真参与，表现良好。',
    '大连外国语大学团委',
  ),
  'campus-2': certificate(
    '荣誉证书',
    '该同学在校园文化活动中表现突出，荣获<b>二等奖</b>，特发此证，以资鼓励。',
    '大连外国语大学学生工作处',
    undefined,
    '#fdf2f2',
  ),
  'campus-3': table(
    '校园文化活动参与名单（节选）',
    ['序号', '学院', '班级', '参与形式'],
    [
      ['1', '软件学院', `软件${CALENDAR.cohort}级`, '工作人员'],
      ['2', '软件学院', `软件${CALENDAR.cohort}级`, '观众（全天）'],
      ['3', '软件学院', `软件${CALENDAR.cohort}级`, '志愿者'],
      ['4', '软件学院', `软件${CALENDAR.cohort}级`, '观众'],
    ],
    '名单由活动主办单位公示，本页为演示用截图。',
  ),
  // 24-25-1: an award from the term before, on a certificate issued in this one
  'campus-4': certificate(
    '荣誉证书',
    `该同学在${inCharacters(HELD_LAST_SEMESTER)}举办的心理情景剧微电影大赛中荣获<b>三等奖</b>，特发此证。`,
    '大连外国语大学学生工作处',
    inCharacters(daysFrom(CALENDAR.of('24-25-1').material.start, 40)),
    '#fdf2f2',
  ),
  'competition-1': certificate(
    '获奖证书',
    '该参赛队在省级大学生学科竞赛中表现优异，荣获<b>省级一等奖</b>。',
    '省大学生竞赛组织委员会',
  ),
  'competition-2': certificate(
    '获奖证书',
    '该同学在全国大学生学科竞赛中荣获<b>国家级三等奖</b>，特发此证。',
    '全国竞赛组织委员会',
    undefined,
    '#f4f7fd',
  ),
  'competition-3': certificate(
    '荣誉证书',
    '该同学在市大学生程序设计竞赛中荣获<b>二等奖</b>。',
    '滨海市大学生竞赛委员会',
  ),
  'certificate-1': cet4Report('531', '189', '196', '146'),
  'certificate-2': table(
    '全国大学英语等级考试 成绩报告（示例）',
    ['考试科目', '总分', '听力', '阅读', '写作和翻译'],
    [['英语六级', '476', '162', '181', '133']],
    '本截图仅用于系统演示，成绩与任何个人无关。',
  ),
  // the other two CET-4 reports the selection's applicants file
  'certificate-5': cet4Report('562', '198', '206', '158'),
  'certificate-6': cet4Report('598', '212', '221', '165'),
  // a CET-4 report cut off above its scores, as a careless screenshot is
  'certificate-4': page(
    `<div class="plain" style="background:#d9dce3">
       <div style="position:absolute;left:0;top:0;width:960px;height:196px;overflow:hidden;background:#fff;
                   box-shadow:0 6px 14px rgba(0,0,0,0.25);padding:48px 56px">
         <div class="bar"></div><h2>全国大学英语等级考试 成绩报告（示例）</h2>
         <table><tr><th>考试科目</th><th>总分</th><th>听力</th><th>阅读</th><th>写作和翻译</th></tr>
         <tr><td>英语四级</td><td>531</td><td>189</td><td>196</td><td>146</td></tr></table>
       </div></div>`,
    '#d9dce3',
  ),
  'certificate-3': certificate(
    '合格证书',
    '该同学参加全国计算机等级考试，成绩合格，特发此证。',
    '考试中心（示例）',
    undefined,
    '#f3f8f3',
  ),
  'practice-1': certificate(
    '社会实践证明',
    '该同学于假期参加“返家乡”社会实践活动，按要求完成调研与服务任务，经考核合格。',
    '大连外国语大学团委',
  ),
  'practice-2': table(
    '志愿服务时长记录（示例）',
    ['服务项目', '时长（小时）', '状态'],
    [
      ['社区养老院助老服务', '4', '已认证'],
      ['图书馆志愿服务', '3', '已认证'],
      ['城市马拉松志愿者', '8', '已认证'],
    ],
    '数据截取自志愿服务平台，本页为演示用截图。',
  ),
  'practice-3': certificate(
    '志愿服务证明',
    '该同学在志愿服务活动中认真负责、热情周到，累计服务时长 12 小时。',
    '大连外国语大学青年志愿者协会',
    undefined,
    '#f4f7fd',
  ),
  'research-1': certificate(
    '立项通知书',
    '经评审，该同学主持的大学生创新创业训练计划项目获准<b>校级立项</b>。',
    '大连外国语大学教务处',
  ),
  'research-2': table(
    '计算机软件著作权登记证书（示例）',
    ['软件名称', '登记号', '权利取得方式'],
    [['校园服务数据可视化平台 V1.0', '2025SR000000（示例）', '原始取得']],
    '登记号为演示用虚构编号。',
  ),
  'blood-1': table(
    '无偿献血证（示例）',
    ['献血量', '献血地点', '编号'],
    [['300 ml', '校园流动献血车', 'DEMO-0000']],
    '编号为演示用虚构编号。',
  ),
  'honour-1': certificate(
    '荣誉证书',
    '该同学在新生军训中表现突出，被评为<b>优秀学生教官</b>。',
    '大连外国语大学武装部',
    undefined,
    '#fdf2f2',
  ),
  'article-1': table(
    '文章发表页（截图示例）',
    ['栏目', '标题'],
    [['校园动态', '青春助老践初心，温情陪伴暖夕阳']],
    '截图来自演示用网页，链接与内容均为虚构。',
  ),
  'sport-1': certificate(
    '荣誉证书',
    '该同学代表学校参加市高校学生阳光体育长跑比赛，荣获<b>团体第三名</b>。',
    '滨海市高校体育协会',
  ),
  // what a reviewer asks for beyond the filing, and a student uploads in answer
  'notice-1': table(
    '获奖名单公示（节选）',
    ['序号', '学院', '作品或队伍编号', '奖项'],
    [
      ['14', '信息学院', 'DEMO-0297', '一等奖'],
      ['15', '计算机学院', 'DEMO-0388', '二等奖'],
      ['16', '信息学院', 'DEMO-0402', '二等奖'],
      ['17', '软件学院', 'DEMO-0415', '二等奖'],
      ['18', '软件学院', 'DEMO-0521', '三等奖'],
    ],
    '名单截取自竞赛组委会公示页面，本页为演示用截图。',
  ),
  'notice-2': certificate(
    '获奖通知',
    '本届竞赛初赛由各市承办赛区组织，赛区获奖名单报省组委会统一审核公布，赛区获奖按<b>省级</b>认定。',
    '省大学生竞赛组织委员会',
    inCharacters(daysFrom(CALENDAR.today, -60)),
    '#f4f7fd',
  ),
  'roster-1': table(
    '参赛队伍名单与成绩（节选）',
    ['序号', '参赛单位', '项目', '队员编号', '成绩'],
    [
      ['7', '大连外国语大学', '健身操舞', 'DEMO-07-01 至 07-08', '团体第三名'],
      ['8', '滨海理工大学', '健身操舞', 'DEMO-08-01 至 08-08', '团体第四名'],
    ],
    '成绩册由赛事组委会印发，本页为演示用截图。',
  ),
  'research-3': certificate(
    '立项通知书',
    '经评审，该同学主持的大学生创新创业训练计划项目获准<b>省级立项</b>，请按计划开展研究。',
    '省教育厅高等教育处（示例）',
  ),
  // the qualifying papers, whole, and each with the one thing missing that
  // an ask or a refusal names (seed/papers.ts)
  'application-1': form(
    '推荐免试研究生申请表',
    [
      ['申请类别', '学术学位'],
      ['前三学年平均学分绩', '见学院导入数据'],
      ['英语水平', '全国大学英语四级'],
    ],
    '本人自愿申请推荐免试攻读硕士学位研究生，保证所填信息与所附材料真实有效。',
    [{ who: '申请人（签字）', signed: true }],
  ),
  'application-2': form(
    '推荐免试研究生申请表',
    [
      ['申请类别', '学术学位'],
      ['前三学年平均学分绩', '见学院导入数据'],
      ['英语水平', '全国大学英语四级'],
    ],
    '本人自愿申请推荐免试攻读硕士学位研究生，保证所填信息与所附材料真实有效。',
    [{ who: '申请人（签字）', signed: false }],
  ),
  'conduct-1': form(
    '推免生思想品德考核表',
    [
      ['政治表现', '积极参加理论学习与主题教育活动'],
      ['遵纪守法', '无违纪处分记录'],
      ['集体活动', '积极参加班级与学院组织的集体活动'],
      ['班主任意见', '思想政治表现良好，遵守校纪校规，同意推荐'],
    ],
    '本人鉴定：在校期间认真学习，遵守校纪校规，团结同学，积极参加志愿服务。',
    [
      { who: '本人（签字）', signed: true },
      { who: '班主任（签字）', signed: true },
    ],
  ),
  'conduct-2': form(
    '推免生思想品德考核表（本人填写部分）',
    [
      ['政治表现', '积极参加理论学习与主题教育活动'],
      ['遵纪守法', '无违纪处分记录'],
      ['集体活动', '积极参加班级与学院组织的集体活动'],
    ],
    '本人鉴定：在校期间认真学习，遵守校纪校规，团结同学，积极参加志愿服务。',
    [{ who: '本人（签字）', signed: true }],
  ),
  'signature-1': certificate(
    '考核意见',
    '经班级评议与班主任审核，该生思想政治表现良好，遵守校纪校规，同意推荐。',
    '大连外国语大学软件学院',
    `班主任（签字）　${inCharacters(SIGNED)}`,
    '#f3f8f3',
  ),
  'transcript-1': transcript(true),
  'transcript-2': transcript(false),
  // what a reviewer asks for on a question with no more to it than its filing
  'campus-5': table(
    '校园文化活动通知（节选）：参与分值',
    ['参与形式', '参与分', '说明'],
    [
      ['观众', '0.2', '签到、签退齐全'],
      ['观众（全天）', '1', '全天签到四次'],
      ['工作人员、志愿者', '0.5', '以主办单位确认的名单为准'],
      ['裁判员、方队队员、仪仗队', '0.8', '以主办单位确认的名单为准'],
      ['讲座听众', '0.1', '部分讲座为 0.2，以当次通知为准'],
    ],
    '参与分以学院发布的活动通知为准，本页为演示用截图。',
  ),
  'practice-4': certificate(
    '实践鉴定意见',
    '该生在实践（服务）期间按要求完成各项任务，工作认真，表现良好。经核实，所报实践（服务）情况属实。',
    '实践接收单位（示例）',
    undefined,
    '#f3f8f3',
  ),
  'research-4': table(
    '项目任务书（成员分工页，节选）',
    ['成员身份', '承担工作', '本人确认'],
    [
      ['主持人', '总体设计与组织实施', '已签字'],
      ['第一参与人', '核心模块设计与实现', '已签字'],
      ['第二参与人', '数据采集与测试', '已签字'],
      ['第三参与人', '文献调研与文档撰写', '已签字'],
    ],
    '任务书经指导教师与学院审核，本页为演示用截图。',
  ),
  // what one episode or scene cites alone, dated to fit it where it shows a date
  'competition-4': certificate(
    '获奖证书',
    '该同学在省级大学生学科竞赛中表现优异，荣获<b>省级一等奖</b>。',
    '省大学生竞赛组织委员会',
    undefined,
    '#f4f7fd',
  ),
  'competition-5': certificate(
    '获奖证书',
    '该参赛队在省级大学生学科竞赛滨海赛区选拔赛中荣获<b>赛区二等奖</b>。',
    '滨海赛区竞赛组织委员会',
    inCharacters(daysFrom(CALENDAR.today, -120)),
  ),
  'competition-6': glared(
    '获奖证书',
    '该参赛队在省级大学生学科竞赛中表现优异，荣获<b>省级一等奖</b>。',
    '省大学生竞赛组织委员会',
  ),
  'campus-6': blurred(
    '荣誉证书',
    '该同学在校园文化活动中表现突出，荣获<b>二等奖</b>，特发此证，以资鼓励。',
    '大连外国语大学学生工作处',
    '#fdf2f2',
  ),
  'notice-3': table(
    '获奖名单更正公告（节选）',
    ['序号', '学院', '参赛编号', '奖项', '备注'],
    [
      ['1', '计算机学院', 'DEMO-0102', '一等奖', ''],
      ['2', '软件学院', 'DEMO-0415', '一等奖', '更正，原公示为二等奖'],
      ['3', '信息学院', 'DEMO-0233', '一等奖', ''],
    ],
    '经组委会复核，原公示名单中参赛编号 DEMO-0415 的奖项有误，现更正为一等奖，特此公告。本页为演示用截图。',
  ),
  'hours-1': table(
    '志愿服务时长记录（示例）',
    ['服务项目', '服务时间', '时长（小时）', '状态'],
    [
      ['开学报到志愿服务', daysFrom(FIRST_SERVICE, -77), '6', '已认证'],
      ['社区养老院助老服务', FIRST_SERVICE, '4', '已认证'],
    ],
    '数据截取自志愿服务平台，本页为演示用截图。',
  ),
  'hours-2': table(
    '志愿服务时长记录（示例）',
    ['服务项目', '服务时间', '时长（小时）', '状态'],
    [
      ['图书馆志愿服务', LATER_SERVICE, '3', '已认证'],
      ['城市马拉松志愿者', daysFrom(LATER_SERVICE, 22), '12', '已认证'],
    ],
    '数据截取自志愿服务平台，本页为演示用截图。',
  ),
  'service-1': certificate(
    '志愿服务证明',
    `该同学于${inCharacters(FIRST_SERVICE, true)}参加社区养老院助老服务，服务时长 4 小时，工作认真负责。`,
    '滨海市社区养老服务中心',
    inCharacters(daysFrom(FIRST_SERVICE, 20)),
    '#f4f7fd',
  ),
  'service-2': certificate(
    '志愿服务证明',
    `该同学于${inCharacters(LATER_SERVICE, true)}参加图书馆志愿服务，服务时长 3 小时，表现良好。`,
    '大连外国语大学图书馆',
    inCharacters(daysFrom(LATER_SERVICE, 5)),
    '#f4f7fd',
  ),
}

/** the pictures that say when: the same picture of another day is another picture */
export const DATED: readonly string[] = [
  'live-service-hours',
  'live-service-confirmation',
  'live-service-duty',
  'campus-3',
  'campus-4',
  'application-1',
  'application-2',
  'conduct-1',
  'conduct-2',
  'signature-1',
  'transcript-1',
  'transcript-2',
  'notice-2',
  'competition-5',
  'hours-1',
  'hours-2',
  'service-1',
  'service-2',
]
