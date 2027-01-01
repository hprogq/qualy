import { help, Ui } from '@qualy/plugin-ui-registry/plugin'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// How the pages of this plugin are used (docs/architecture/help.md). What is
// put into a text is a word of the screen, so it says what the screen says.

const m = messageRefs<typeof M>(import.meta.url)

export const helpTopics = [
  Ui.help({
    id: 'assessment-publication/manage',
    title: text(m.help_manage),
    pages: ['assessment-publication/manage'],
    permissions: ['assessment.publication.manage'],
    ask: text(m.help_manageAsk),
    body: help`On ${text(m.navigation_manage)} (page:assessment-publication/manage). A publication is a fixed copy of the results as of one moment: what happens in the batch later does not change it.
1. ${text(m.make_title)}: choose the moment of the data, now, a date, or when a stage began, and press ${text(m.make_action)}. Nobody but staff sees a draft.
2. ${text(m.tab_checks)}: ${text(m.check_whole)} compares the copy with the records of the batch and has to agree. The others are for information: changes since, people with the same total, claims not counted because they were not settled yet, and ${text(m.check_against)}.
3. ${text(m.tab_settings)}: the name and a note; ${text(m.set_timing)}, with a stage of the batch or with times of its own; what is shown, each person's own points only, or a list as well, with or without ranks; ${text(m.set_within)}, who sees the list; ${text(m.set_items)}; ${text(m.set_ties)}, what decides between equal totals, without which they share a rank.
4. ${text(m.act_preview)} shows it as one of the participants sees it, on a computer or a phone.
5. ${text(m.act_confirm)}: participants see it from the time that was set.
Afterwards: ${text(m.act_withdraw)} turns one that has not begun back into a draft; ${text(m.act_end)} ends one that is open, with a reason participants can read; ${text(m.act_remake)} makes the draft anew with newer data; ${text(m.act_export)} makes an Excel file, also of the people who have not looked at it yet.
Results that were corrected after an appeal go into the next publication, not into this one.`,
  }),
  Ui.help({
    id: 'assessment-publication/mine',
    title: text(m.help_mine),
    pages: ['assessment-publication/round'],
    ask: text(m.help_mineAsk),
    body: help`${text(m.navigation_mine)} (page:assessment-publication/round) shows a participant their total, every group with its points and, where it is published, their rank and the list. ${text(m.fact_asOf)} is the moment the data was taken: what was settled later is not in it and is named beside it.
Somebody who disagrees appeals the claim concerned on their page of claims (page:assessment/batch-my-entries), while the stage opens appeals. An appeal that succeeds changes the claim at once and the next publication, not this one.`,
  }),
]

/** what this plugin puts on the pages of others, told beside them to whoever sees it */
export const partHelp = {
  waiting: help`A notice on the overview when the time of a publication has come and nobody has confirmed it.`,
  onShow: help`A notice on the overview while results are published, with ${text(m.notice_read)}.`,
  ending: help`Where a batch is ended: whether its results have been published. It is only pointed out and keeps nobody from ending it.`,
  following: help`On a stage that a publication follows: the publication moves along with the times of the stage.`,
}
