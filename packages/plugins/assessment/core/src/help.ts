import { help, only, Ui } from '@qualy/plugin-ui-registry/plugin'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// How the pages of this plugin are used (docs/architecture/help.md). What is
// put into a text is a word of the screen, so it says what the screen says.

const m = messageRefs<typeof M>(import.meta.url)

export const helpTopics = [
  Ui.help({
    id: 'assessment/rounds',
    title: text(m.help_rounds),
    pages: ['assessment/batches'],
    body: help`Everything about the assessments the person has to do with begins here: those they take part in, review or run. One round of an assessment, for example of one semester, is a batch, and its participants, items, claims, reviews and results belong to it.
What one learns here: which batches there are, how far each of them is, until when its current stage lasts, and in which of them something waits for the person (${text(m.rounds_tasks)}) or has changed (${text(m.rounds_unread)}: results of reviews they have not read yet).
What one does here: open a batch (${text(m.rounds_enter)}) and go on with what there is to do in it; look at the results of one that has ended.${only('assessment.batch.manage')` Create a new batch.`}
How the page works, only for who asks about that: ${text(m.rounds_viewFront)} shows the batch that needs attention first and the others by running, draft and ended; ${text(m.rounds_viewList)} is a table that can be sorted, filtered by status and paged. The two can be switched once there are five batches or more.`,
  }),
  Ui.help({
    id: 'assessment/create-round',
    title: text(m.help_createRound),
    pages: ['assessment/batches', 'assessment/batch'],
    permissions: ['assessment.batch.manage'],
    ask: text(m.help_createRoundAsk),
    body: help`What is needed: units whose people the person manages, and enabled user types. What items go by can be prepared first or added later: regulations (page:assessment-basis/charters), dictionaries (page:assessment-basis/dictionaries) and formulas (page:assessment-formula/list).
1. On ${text(m.batch_title)} (page:assessment/batches) press ${text(m.batch_new)}.
2. ${text(m.batch_stepBasics)}: the name, and ${text(m.batch_materialRange)}, the span in which the dates of materials have to lie; both days count.
3. ${text(m.batch_stepScope)}: choose units and user types; their people become the first participants. Press ${text(m.action_create)}. The batch is a draft: participants do not see it yet.
4. The overview of the draft shows ${text(m.setup_title)}, a list of what is still missing:
   - ${text(m.people_title)} (page:assessment/batch-results): add or remove people.
   - ${text(m.navigation_phases)} (page:assessment/batch-phases): add stages, or apply a template of stages, and say what each of them opens.
   - ${text(m.items_tab)} (page:assessment/batch-items): the groups, their limits and the items. New items are unpublished; participants only see published ones.
5. It is best to check on ${text(m.navigation_access)} (page:assessment/batch-access) that every unit has its reviewers.
6. The batch starts when its first stage starts: on ${text(m.navigation_phases)} set the start time of the first stage. There is no separate start button.
Later on everything can still be changed; changes to items with claims ask what is to become of those claims.`,
  }),
  Ui.help({
    id: 'assessment/stages',
    title: text(m.help_stages),
    pages: ['assessment/batch-phases'],
    permissions: ['assessment.batch.manage'],
    ask: text(m.help_stagesAsk),
    body: help`A batch is a row of stages, one after another without gaps: a stage ends when the next one starts. What participants and reviewers can do depends on what the current stage opens.
- ${text(m.stages_add)} puts a stage at the end or behind another one; ${text(m.stages_fromTemplate)} applies a prepared row of stages.
- ${text(m.stages_setTime)}: a stage needs a start time; stages without one wait. Moving a start can carry the following stages along.
- ${text(m.stages_openings)}: tick what the stage opens, such as ${text(m.permission_entryCreate)}, ${text(m.permission_entryEdit)}, ${text(m.permission_entrySubmit)}, ${text(m.permission_entryWithdraw)}, ${text(m.permission_entryAppeal)}, ${text(m.permission_reviewProcess)}, ${text(m.permission_entryRecord)}. A warning is shown where something is opened that nobody can finish, for example submitting without any reviewing afterwards.
- ${text(m.stages_scope)}: a stage can be limited to some items (${text(m.stages_onlyItems)}) or some participants (${text(m.stages_onlyPeople)}). Reviews are not affected by that.
- ${text(m.stages_enterNow)} enters the next stage at once; it cannot be undone. If that stage has a start time, the permission ${text(m.permission_batchForceAdvance)} and a reason are needed.
- ${text(m.stages_undate)} takes the time of a stage away, ${text(m.stages_drop)} deletes one that has not begun.
Press ${text(m.items_save)} after changes of what a stage opens. Changes of the current stage hold at once.`,
  }),
  Ui.help({
    id: 'assessment/roster',
    title: text(m.help_roster),
    pages: ['assessment/batch-results'],
    permissions: ['assessment.batch.manage'],
    ask: text(m.help_rosterAsk),
    body: help`${text(m.people_title)} (page:assessment/batch-results) has who takes part, with how far their claims are and their total.
- ${text(m.roster_addTitle)}: by unit, or by name or number; several numbers can be pasted at once.
- ${text(m.people_removeOne)}: a removed person can no longer file and is left out of later publications. Their claims and points are kept, and ${text(m.people_readmit)} brings all of it back. Removed people are listed under ${text(m.people_removed)}.
- ${text(m.people_moved)}: when somebody changed units, type or status in the organization, the batch does not follow by itself. ${text(m.people_syncOne)} takes over the change; ${text(m.people_keepOne)} leaves the batch as it is.
- ${text(m.people_changes)} has who added, removed or synchronized whom and when.
- ${text(m.people_exportTitle)} makes an Excel file with units, totals, groups and items. It has no ranks: those are for the publication to say.`,
  }),
  Ui.help({
    id: 'assessment/items',
    title: text(m.help_items),
    pages: ['assessment/batch-items'],
    permissions: ['assessment.batch.manage'],
    ask: text(m.help_itemsAsk),
    body: help`${text(m.items_tab)} (page:assessment/batch-items) has the whole scheme as a tree: groups, groups in groups, and items in them.
- The total and the name of the whole are changed at the top of ${text(m.paper_all)}. A group has a name, an upper and a lower limit and the group above it: points beyond its limit do not count.
- ${text(m.items_groupNew)} adds a group, ${text(m.paper_newQuestion)} an item. Pressing a line in the list opens a menu: ${text(m.paper_details)}, ${text(m.paper_setup)}, copy, move, and for published items stop.
- An item is set up on its own pages (${text(m.paper_setup)}) and then saved. Until it is published (${text(m.items_publish)}) participants do not see it; several unpublished items can be ticked and published together.
- Groups and items can be dragged to change their order or their group. Moving a published item asks for a reason.
- An item that has been published can be stopped (${text(m.items_void)}) with a reason, not deleted: its approved claims then no longer count, until it is ${text(m.items_restore)}. One never published can be deleted.
- ${text(m.paper_due)} lists what is unfinished: items not fully set up, units without reviewers. ${text(m.paper_record)} has who changed what.
Items can also be drafted by the assistant from clauses of a regulation or from pasted rules.`,
  }),
  Ui.help({
    id: 'assessment/item-setup',
    title: text(m.help_itemSetup),
    pages: ['assessment/batch-items'],
    permissions: ['assessment.batch.manage'],
    body: help`An item has these pages, in any order; what is missing is marked in the list at the left, and saving waits for it.
- ${text(m.setup_basics)}: name, description, and how it is handled. ${text(m.setup_modeReview)}: somebody files it and reviewers decide. Without review: it counts when it is submitted, and there is no appeal. Automatic: everybody gets it once, and nobody files it; that cannot be changed any more once the item is published. ${text(m.setup_doorOwn)} and the recording by staff (${text(m.record_tab)}) can both be chosen.
- ${text(m.setup_scoring)}: ${text(m.items_calculatorFixed)} gives every claim the same points; ${text(m.items_calculatorTable)} looks them up by one or two conditions, such as level and place, and a table can be pasted from Word or Excel; a formula computes them from parameters. Further: how many claims one person may file and how many of them count.
- ${text(m.setup_fields)}: three kinds stand apart. Parameters of the scoring are either a fixed value or determined per claim. Determined fields are settled by the reviewer and decide the points. Filed fields are what the participant fills in. A determined field can be linked to a filed one and then begins with its value.
- ${text(m.setup_review)}: ${text(m.setup_steps)} are gone through one after another, each by a role at a level (${text(m.setup_stepAtLevel)}) or by the nearest holder of a role (${text(m.setup_stepUpward)}). ${text(m.setup_stepsAgain)} are for appeals and for what reviewers pass on. ${text(m.setup_reuse)} copies the flow of another item. An item only recorded by staff needs no review steps, but needs an appeal step.
- ${text(m.setup_basis)}: the rule in words, clauses of regulations, dictionaries, and points only reviewers see (${text(m.setup_basisNotes)}). For each regulation one chooses whether only the cited clauses or the whole original is open to participants.
- ${text(m.setup_versions)}: every save is a version with what changed, by whom and why; an older one can be restored.
${text(m.preview_title)} tries the item as one of the participants: the score, who would review it and what they can read. It writes nothing.
A change that touches claims already filed asks on saving: whether claims that no longer fit are returned, and whether running reviews keep the old flow.`,
  }),
  Ui.help({
    id: 'assessment/reviewers',
    title: text(m.help_reviewers),
    pages: ['assessment/batch-access'],
    permissions: ['assessment.batch.manage'],
    ask: text(m.help_reviewersAsk),
    body: help`${text(m.navigation_access)} (page:assessment/batch-access) says who may do what in this batch.
- ${text(m.access_tabPeople)}: everybody with a permission here and where it comes from. One of them can be stopped for this batch only, and started again.
- ${text(m.access_tabDuties)}: every unit and step with its reviewers. ${text(m.access_dutyVacant)}: claims wait at that step. ${text(m.access_appointReviewers)} names somebody, who then goes on with what waits. ${text(m.access_handoverKey)} hands the work of one reviewer to another.
- ${text(m.access_tabTemporary)}: an authorization for this batch alone, with an end: a day, the end of a stage or of the batch. Several can be brought in from a file; it offers a template with the vacant duties.
- ${text(m.access_tabChanges)}: roles given in the organization after the batch was created do not hold here by themselves; they are accepted or refused here. What the organization takes away is gone at once.
- ${text(m.access_tabActs)}: who changed which permission and when.
Nobody can authorize themselves, and nobody reviews their own claims.`,
  }),
  Ui.help({
    id: 'assessment/batch-settings',
    title: text(m.help_settings),
    pages: ['assessment/batch-settings'],
    permissions: ['assessment.batch.manage'],
    body: help`${text(m.navigation_settings)} (page:assessment/batch-settings) has:
- ${text(m.settings_basics)}: ${text(m.settings_name)}; ${text(m.batch_materialRange)}, in which the dates of materials have to lie, so claims already filed limit how far it can be narrowed; ${text(m.settings_timezone)}, for showing times and for setting the times of stages, changing it does not move stages that have a time; ${text(m.settings_note)}, shown on the overview to participants and staff.
- ${text(m.settings_terms)}: how long participants have when a reviewer asks for more material or returns a claim. ${text(m.settings_termsMin)}, ${text(m.settings_termsMax)} and ${text(m.settings_termsPreset)} say what a reviewer may choose. When time runs out, a first review ends as not approved, and an appeal or a reopened review keeps the former result. Without it there is no deadline.
- ${text(m.settings_rejectReasons)} and ${text(m.settings_escalateReasons)}: what reviewers choose from when they refuse a claim or pass it on. Built-in names cannot be changed; own ones that were used can only be turned off. Statistics count by them.
- Points for reviewers that hold for all items of the batch, and the settings of AI review advice, where the institution has opened it.
- ${text(m.settings_lifecycle)}: end the batch, open it again, or delete a draft.
- ${text(m.settings_changes)}: who changed which setting and why.`,
  }),
  Ui.help({
    id: 'assessment/end-round',
    title: text(m.help_endRound),
    pages: ['assessment/batch-settings'],
    permissions: ['assessment.batch.manage'],
    ask: text(m.help_endRoundAsk),
    body: help`On ${text(m.navigation_settings)} (page:assessment/batch-settings), under ${text(m.settings_lifecycle)}:
- ${text(m.action_archive)}: the batch becomes read-only. It needs the last stage to have begun and every claim to be settled. Whether the results were published is only pointed out. Data and results stay readable.
- ${text(m.action_reopen)}: adds a new stage after the others that begins at once; a name for it and a reason are asked for.
- ${text(m.action_delete)}: only for a draft that never started. Stages, items and participants go with it, for good.`,
  }),
  Ui.help({
    id: 'assessment/claims',
    title: text(m.help_claims),
    pages: ['assessment/batch-claims'],
    permissions: ['assessment.batch.manage', 'assessment.entry.read-all'],
    ask: text(m.help_claimsAsk),
    body: help`${text(m.records_tab)} (page:assessment/batch-claims) has every claim that was submitted, for people who may read all of them. Items are chosen at the left.
- It can be searched by name, number or content, filtered, and sorted. ${text(m.records_stateStuck)} means that the step has no reviewer.
- With one item chosen there are figures of its fields too (${text(m.records_fields)}).
- ${text(m.records_checks)}: ${text(m.records_differ)} finds claims of the same thing that were determined differently, ${text(m.records_again)} the same content filed twice, ${text(m.records_sameFile)} the same file used more than once, ${text(m.records_movedKind)} where the reviewer changed what was filed. Each group can be marked as checked.
- ${text(m.records_acts)}: every decision of every reviewer.
- For ticked claims, as far as the person is permitted: ${only('assessment.batch.manage')`return claims under review to their participants;`} ${only('assessment.review.reopen', 'assessment.batch.manage')`reopen the review of settled ones (${text(m.permission_reviewReopen)}), which goes through the appeal steps while the old result stands;`} or correct what was determined (${text(m.permission_entryRedetermine)}), which needs a reason and can be appealed.
- ${text(m.records_export)} makes an Excel file.`,
  }),
  Ui.help({
    id: 'assessment/office',
    title: text(m.help_office),
    pages: ['assessment/batch-record'],
    permissions: ['assessment.entry.record'],
    ask: text(m.help_officeAsk),
    body: help`${text(m.record_tab)} (page:assessment/batch-record) is for items that staff record, such as deductions or what comes from a list. A record counts at once; the person concerned can appeal it. It is only possible while the current stage opens it.
- ${text(m.office_record)}: choose the item, then one or several people, fill in the content and ${text(m.office_basis)}, which they can read. An item that needs files is recorded for one person at a time.
- ${text(m.office_import)}: choose the item, ${text(m.office_takeTemplate)}, fill it in without changing its first row, and upload it. Every row is checked first; rows with mistakes are shown with the reason. ${text(m.office_rowsUnsure)} are rows somebody has to look at.
- ${text(m.office_open)} lists who has no record yet.
- ${text(m.office_acts)}: every act as a whole; an import or an act can be revoked at once, or a single record by itself. What was revoked no longer counts and stays listed.`,
  }),
  Ui.help({
    id: 'assessment/reviewing',
    title: text(m.help_reviewing),
    pages: ['assessment/batch-reviews', 'assessment/review-instance'],
    permissions: ['assessment.review.process', 'assessment.batch.manage'],
    ask: text(m.help_reviewingAsk),
    body: help`${text(m.review_tab)} (page:assessment/batch-reviews): ${text(m.queue_waiting)} has what waits for the person, ${text(m.queue_asked)} what they asked participants for, ${text(m.queue_done)} what they decided. ${text(m.queue_begin)} opens the first one; after each decision the next one opens by itself.
At the desk: what was filed and what is determined stand at the left, the materials in the middle, and at the right the basis (${text(m.bench_basis)}), the course of the review and the other claims of the same person.
The reviewer settles the determined fields, which decide the points; the points themselves are never typed in. Then:
- ${text(m.bench_pass)}: it goes to the next step, or counts after the last one. Where the value filed was changed, a reason is asked for.
- ${text(m.bench_refuse)}: a reason is chosen and explained; the participant reads it. While filing is open they can correct and submit again.
- ${text(m.bench_ask)}: says which files or words are missing and by when; the claim waits meanwhile.
- ${text(m.bench_raise)}: passes a doubtful claim to the appeal steps of the item.
The last decision can be taken back for a moment. Hints of AI review advice, where they are shown, are only hints: nothing is decided by them.
If nothing can be reviewed, the current stage does not open it, or the list is simply empty.`,
  }),
  Ui.help({
    id: 'assessment/statistics',
    title: text(m.help_statistics),
    pages: ['assessment/batch-statistics'],
    permissions: ['assessment.batch.manage', 'assessment.statistics.view'],
    ask: text(m.help_statisticsAsk),
    body: help`${text(m.statistics_title)} (page:assessment/batch-statistics). At the top one chooses ${text(m.statistics_source)}, live or as of a publication, and ${text(m.statistics_scope)}, some units.
Results:
- ${text(m.statistics_mean)}, ${text(m.statistics_median)}, ${text(m.statistics_deviation)} (how far totals lie apart), ${text(m.statistics_lower)} and ${text(m.statistics_upper)} (a quarter of the people lie below, a quarter above).
- ${text(m.statistics_cut)}: the total of the last place, for a number or a share of places. ${text(m.statistics_next)}: how far the next person is behind. ${text(m.statistics_near)}: how many totals lie close to that line, for whom a small change decides.
- For a group: ${text(m.statistics_rate)} is the average as a share of its limit; ${text(m.statistics_full)} how many reached the limit, a high value means that the group hardly tells people apart any more; ${text(m.statistics_part)} how much of the differences between totals comes from it; ${text(m.statistics_moved)} how many of those within the places would change if the group did not count.
- For units: the share of differences that lies between units. Clearly more than chance would give means that totals of different units should be compared with care.
Items: ${text(m.statistics_taking)} is the share of participants with points in it, ${text(m.statistics_passRate)} of settled claims that were approved, ${text(m.statistics_perPerson)} only counts people with points.
Reviews: progress and a forecast at the pace of the last three days; waiting and working times, where the median is the middle one and the 90th percentile is not exceeded by nine of ten. For reviewers, ${text(m.statistics_expectedRate)} is what their items on the whole would give; ${text(m.statistics_off)} is the distance from it. Beyond the 99.8% limit it is hardly chance, which is a reason to look, not a verdict. ${text(m.statistics_again)} counts decisions that were changed later.`,
  }),
  Ui.help({
    id: 'assessment/file-claim',
    title: text(m.help_file),
    pages: ['assessment/batch-my-entries'],
    ask: text(m.help_fileAsk),
    body: help`For participants of a batch, on ${text(m.entry_tab)} (page:assessment/batch-my-entries).
1. Choose an item at the left and press ${text(m.mine_new)}. ${text(m.mine_needs)} says what is asked for, until when, how many claims are possible and who reviews them.
2. Fill in the fields and upload the materials. Dates have to lie within the material range of the batch.
3. ${text(m.entry_saveDraft)} keeps it; a draft does not count and is not reviewed. ${text(m.entry_saveAndSubmit)} sends it to review.
Whether one can file or submit now depends on the current stage and may be limited to some items.
Before a review has come to anything, ${text(m.entry_withdraw)} takes it back as a draft. ${text(m.entry_abandon)} gives a claim up for good; one that was approved then no longer counts.
Some items are recorded by staff or given to everybody: there is nothing to file for those.
The assistant does not file, change or submit claims for anybody.`,
  }),
  Ui.help({
    id: 'assessment/after-review',
    title: text(m.help_after),
    pages: ['assessment/batch-my-entries', 'assessment/batch-my-result'],
    ask: text(m.help_afterAsk),
    body: help`On ${text(m.entry_tab)} (page:assessment/batch-my-entries) every claim shows where it is and, once it is settled, why.
- ${text(m.claims_stateAsked)}: the reviewer needs files or an explanation. Open the claim, press ${text(m.entry_supplementAnswer)} and hand it in before the deadline that is shown; otherwise it counts as not approved.
- ${text(m.claims_stateReturned)}: change it and submit it again before the deadline.
- ${text(m.claims_stateRefused)}: the reason is in the claim. While filing is open it can be corrected and submitted again.
- ${text(m.entry_appeal)}: against a result, with a reason, while the stage opens appeals. Each decision can be appealed once. Others than before look at it; the former result stands until then.
- Items without appeal steps, and those that count on submission, cannot be appealed.
${text(m.result_tab)} (page:assessment/batch-my-result) shows how the total comes about: every group with its limit, what counts, and what does not because a limit was reached. It follows the reviews and is only final once it is published.`,
  }),
  Ui.help({
    id: 'assessment/library',
    title: text(m.help_library),
    pages: ['assessment/library'],
    body: help`${text(m.navGroup_library)} (page:assessment/library) gathers what batches are built from, as far as the person is permitted to see it: regulations (page:assessment-basis/charters), which items cite as their basis; dictionaries (page:assessment-basis/dictionaries), lists that help reviewers look names up; formulas (page:assessment-formula/list), which compute points, and templates of them. All of them belong to the institution and are used in any number of batches. Each can be kept and changed here without touching a batch: a batch keeps the version it uses until somebody there takes over a newer one.`,
  }),
  Ui.help({
    id: 'assessment/own-batches',
    title: text(m.help_ownRounds),
    pages: ['assessment/account-batches'],
    body: help`${text(m.person_batchesTab)} (page:assessment/account-batches) lists every batch the person takes part in or took part in, with the total. Opening one leads to its results with every detail. What the batches are about and what there is to do in them stands on ${text(m.batch_title)} (page:assessment/batches).`,
  }),
]

/** what this plugin puts on the pages of others, told beside them to whoever sees it */
export const partHelp = {
  personRounds: help`${text(m.person_batchesTab)}, on the page of a person: the batches they take part in, with the unit they stand under there.`,
  personClaims: help`${text(m.person_entriesTab)}, on the page of a person: their claims in all batches, with item and state.`,
}
