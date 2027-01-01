import { help, only, Ui } from '@qualy/plugin-ui-registry/plugin'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// How the pages of this plugin are used (docs/architecture/help.md). What is
// put into a text is a word of the screen, so it says what the screen says.

const m = messageRefs<typeof M>(import.meta.url)

export const helpTopics = [
  Ui.help({
    id: 'assessment-basis/charter-import',
    title: text(m.help_charter),
    pages: ['assessment-basis/charters', 'assessment-basis/charter'],
    ask: text(m.help_charterAsk),
    body: help`${text(m.library_title)} (page:assessment-basis/charters) keeps the regulations an assessment goes by, cut into clauses that items can cite.
1. Press ${text(m.import_title)} or drop files on the page: PDF, Word, pictures and text, up to 20 MB and 200 pages each. Choose the unit they belong to. Several can go at once.
2. They are read in the background and stand under ${text(m.pending_title)} meanwhile. A file with a password asks for it. Where a file looks like a new edition of a regulation that is there already, it says so, and one chooses between a new edition and a regulation of its own.
3. Open it and proofread: the original stands beside the text. Places that could not be read for sure are marked ${text(m.proof_due)} and have to be settled. Clauses can be edited, split, joined, moved a level up or down, or left out; what was left out can be brought back.
4. A file without numbered clauses can be put in order by ${text(m.arrange_title)}, where the institution has opened it; every proposal is accepted or refused by hand.
5. ${text(m.common_save)}, then ${text(m.act_publish)}. Only then can items cite its clauses.`,
  }),
  Ui.help({
    id: 'assessment-basis/charter-editions',
    title: text(m.help_charterLater),
    pages: ['assessment-basis/charter', 'assessment-basis/charters'],
    body: help`On the page of a regulation (page:assessment-basis/charter):
- A new edition is made by editing the text or with ${text(m.edition_upload)}, and holds once it is published. Items keep the edition they cite; whoever runs the batch sees that there is a newer one, compares and decides. The regulation of another year is a regulation of its own, not an edition.
- ${text(m.view_versions)} compares editions, ${text(m.view_uses)} lists the items that cite it.
- ${text(m.view_sharing)}: other units may cite it too. Units below the owner have it anyway. Taking a share back does not touch what is cited already.
- ${text(m.act_withdraw)}: it can no longer be cited anew; what cites it stays valid. ${text(m.act_reinstate)} undoes that.
Whether participants may read the whole original or only the cited clauses is decided on each item, not here.`,
  }),
  Ui.help({
    id: 'assessment-basis/dictionaries',
    title: text(m.help_dictionary),
    pages: ['assessment-basis/dictionaries', 'assessment-basis/dictionary'],
    ask: text(m.help_dictionaryAsk),
    body: help`A dictionary is a list to look names up in, such as recognized contests or partner institutions (page:assessment-basis/dictionaries). While a claim is reviewed the rows with a similar name are shown beside it. It is a hint for people and never changes a score.
- ${text(m.dictionaries_new)} begins an empty one; ${text(m.import_dictionary)} takes the tables of Excel, Word, PDF or pictures. Several tables of one file can become one dictionary.
- Each needs a ${text(m.fields_key)}: the column or columns that tell its rows apart.
- It is edited like a table: paste, fill, insert, filter. An import into one that is there fills blanks, adds rows, and leaves what differs to be decided.
- ${text(m.common_save)} keeps the work, ${text(m.dictionary_publishFirst)} or ${text(m.dictionary_publishNew)} makes it count. Items go on with the version they use until somebody updates them.
- Items cite dictionaries on their page for the basis. ${text(m.dictionary_withdrawKey)} keeps it from being cited anew.`,
  }),
]

/** what this plugin puts on the pages of others, told beside them to whoever sees it */
export const partHelp = {
  roundPoints: help`${only('assessment.batch.manage')`${text(m.points_title)}: what reviewers have to look at for every item of the batch, one line each. Participants do not see it. Points for one item stand on that item.`}`,
  questionBasis: help`${only('assessment.batch.manage')`On the page of an item for its basis: cite clauses of regulations and dictionaries, decide for each regulation whether participants may read the whole of it, and write points for reviewers of this item. When a regulation or dictionary has a newer version it says so, and one compares and takes it over.`}`,
  questionReading: help`${text(m.reading_title)}: the clauses an item goes by can be read there, and the whole regulation where that was opened.`,
  claimBasis: help`Beside a claim under review: the clauses it is judged by, the rows of dictionaries with a similar name, and the points to look at, for the reviewer to tick off.`,
}
