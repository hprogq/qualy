import fs from 'node:fs'
import path from 'node:path'
import type { Rolldown } from 'vite'
import { ofMotionMini } from './motion-mini.ts'

// How the browser's chunks are pooled (vite.rsc.config.ts), decided by what
// a request costs.
//
// Splitting is not free the way it looks in a `dist` listing. On the
// link a phone actually has, a request costs a round trip whatever it
// carries, and over HTTP/1.1 only six are in flight at once - so a
// chunk under a kilobyte is almost entirely latency. Opening the
// batch list asked
// for 61 files; 22 of them were under 2 KB and held 13 KB between
// them.
/** where a pool of messages several pages say is merged into its nearest neighbour */
export const MESSAGE_POOL_BYTES = 48 * 1024

/**
 * The package a compiled message belongs to. Its name begins with the
 * package's, and one package's name may begin with another's: the longest that
 * fits is the owner. Read once the first message is pooled, when they have all
 * been compiled (packages/build/messages).
 */
const messageOwner = (() => {
  let owners: readonly string[] | undefined
  return (id: string): string => {
    const [, compiled, name] = /^(.*)[\\/]paraglide[\\/]messages[\\/]([^\\/]+)$/.exec(id) ?? []
    if (compiled === undefined || name === undefined) return 'any'
    owners ??= fs
      .readdirSync(path.join(compiled, 'facades'))
      .filter((file) => file.endsWith('.js'))
      .map((file) => file.slice(0, -'.js'.length).replaceAll('-', '_'))
      .toSorted((one, other) => other.length - one.length)
    return owners.find((owner) => name.startsWith(`${owner}_`)) ?? 'any'
  }
})()

/**
 * What a server hands to a page only for some of those who open it: the table of
 * the rounds, for whoever has chosen it. All that one server module names is one
 * group otherwise, and the page of everybody else would come with it.
 */
const APART = /[\\/]client[\\/]rounds[\\/](?:ListOutline|RoundsList)\.tsx$/

/** the group a client module goes into, for those that are not to go with their page */
export const clientGroupOf = ({
  normalizedId,
  serverChunk,
}: {
  readonly normalizedId: string
  readonly serverChunk: string
}): string | undefined => (APART.test(normalizedId) ? `${serverChunk}-apart` : undefined)

/** the words of a round's frame, of its front page and of the page of all rounds, by what they begin with */
const FRONT_WORDS = new RegExp(
  String.raw`[\\/]paraglide[\\/]messages[\\/]qualy_plugin_assessment_(?:${[
    '(?:activity|batch|desk|flow|navigation|overview|permission(?:group|hint)?|rounds|status|times|zone)_',
    'claims_(?:act|draft|drop|part|reason|revise|state|timeleft)',
    'entry_(?:resume|status)',
    'deadline_at',
    'items_(?:stuck|tab)',
    'participantresults_tab',
    'placement_prompt',
    'settings_timezone',
    'stages_count',
  ].join('|')})`,
)

export const chunkPools: NonNullable<Rolldown.OutputOptions['codeSplitting']> = {
  groups: [
    // Two leaves every document loads before anything else, each its own
    // request of a few hundred bytes: vite's preload helper (which
    // @vitejs/plugin-rsc 0.5.41 stopped sharing a chunk with) and the
    // document's identity, which leans only on the platform pool below.
    // So do the two that say how sheets of paper are laid: what opens a page
    // out of one of them stands in the entry of every document.
    {
      name: 'boot-leaves',
      test: /(?:(?:^|[\\/\0])vite[\\/]preload-helper|[\\/]packages[\\/]web[\\/]runtime[\\/]src[\\/](?:session[\\/]document-identity|missing-code)\.ts$|[\\/]packages[\\/]web[\\/]ui[\\/]src[\\/]components[\\/]sheaf[\\/](?:shape|sheet-styles)\.ts$)/,
      priority: 4,
      includeDependenciesRecursively: false,
    },
    // The typed transport's schemas and implementation have no UI imports.
    // Keep those mutually dependent leaves together without pulling widgets
    // or query observers into the bootstrap graph. What a list of rows is
    // asked with is among them: the api of people, which every document's
    // client is made from, has one.
    {
      name: 'platform-api',
      test: /[\\/](?:node_modules[\\/]effect[\\/]|packages[\\/](?:core[\\/](?:api-kit|text|table)|contracts[\\/](?:app|auth|i18n|org|rbac|release|settings|ui))[\\/]src[\\/])/,
      priority: 3,
      includeDependenciesRecursively: false,
    },
    // Query's providers and observers are one document-level dependency.
    // They import no product module and can share a stable vendor chunk.
    // What makes a query of a call stands with them: every document makes
    // some, and not every one of them calls the hooks beside it.
    {
      name: 'query',
      test: /[\\/](?:node_modules[\\/]@tanstack[\\/](?:query-core|react-query)[\\/]|packages[\\/]web[\\/]runtime[\\/]src[\\/](?:data[\\/](?:query(?:-hydration|-key)?|api-query|read-ahead|whole-list)|feedback[\\/]problem-reference)\.tsx?$)/,
      priority: 3,
      includeDependenciesRecursively: false,
    },
    // The formatter, its two locales and zone adapter are one leaf of the
    // graph. Keep them together without drawing the calendar widgets in.
    {
      name: 'date-format',
      test: /[\\/](?:node_modules[\\/](?:date-fns|@date-fns[\\/]tz)[\\/]|packages[\\/]core[\\/]date-format[\\/]src[\\/])/,
      priority: 3,
      includeDependenciesRecursively: false,
    },
    // What every document asks about its own reader's session, the sign-in
    // page's included; and how that reader is shown once there is one. The
    // client is made from the whole api of the plugin, whichever part a page
    // asks.
    {
      name: 'own-session',
      test: /[\\/]packages[\\/]plugins[\\/](?:base[\\/]auth[\\/]src[\\/](?:api[\\/][a-z-]+|api|server[\\/]errors|client[\\/](?:api|locale-choice))|infra[\\/]captcha[\\/]src[\\/]contract)\.tsx?$/,
      priority: 3,
      includeDependenciesRecursively: false,
    },
    {
      name: 'reader-marks',
      test: /[\\/]base[\\/]auth[\\/]src[\\/]client[\\/](?:initials|identity|identity-bits|UserMenu|DrawerAccount|DrawerIdentity|DrawerSignOut|account[\\/]use-sign-out)\.tsx?$/,
      priority: 3,
      includeDependenciesRecursively: false,
    },
    // Presentation primitives and their shared contexts are one foundation.
    // The shared document clock, band context and overlay bookkeeping
    // are also leaves; these should not be three more requests per screen.
    // The kinds of failure, the reader's zone and what a list is joined with
    // are leaves every document reads too.
    // So are the page references and their hooks, which any surface may
    // reach: left to pool by who imports them, each became a request alone.
    // Product surfaces and the providers that use them remain outside it.
    {
      name: 'document-foundation',
      test: /[\\/]packages[\\/]web[\\/](?:brand[\\/]src[\\/]|i18n[\\/]src[\\/](?:list|locale-channel)\.|ui[\\/]src[\\/](?:theme[\\/]|lib[\\/](?:autofill|column-widths|entrance|heading-rank|link-styles|tip|visually-hidden|veil|xstyle|overlay-motion|panel|layout-preference-spec|inert-background|(?:use-)?focus-back)\.|hooks[\\/](?:use-ahead|use-arrival|use-carried|use-coming|use-enters|use-hydrating|use-keyboard-room|use-light|use-lingering|use-mobile|use-page-edge|use-still|use-unfolding)\.|components[\\/](?:spinner|portal|at-width|avatar|badge|field-fill|named-icon|outline[\\/][a-z-]+|strip|layout-preferences|page-container|pager|popover|reveal|skeleton|ticker|toggle-group|tooltip)\.)|runtime[\\/]src[\\/](?:shared-context|runtime-context|feedback[\\/]failure-kind|live[\\/]live-channel-context|session[\\/]identity|routing[\\/](?:coming-page|links|navigation(?:-progress)?|pages|page-hooks|trail|way-back)|document[\\/](?:assistant|entrance|page-title|document-now|document-zone|screen-fill|screen-foot|subject|workspace-capabilities))\.tsx?$)/,
      priority: 4,
      includeDependenciesRecursively: false,
    },
    // What every document draws with besides that foundation: the boxes that
    // open over a page, the words for what failed, the gate around a page
    // being left and the slots a shell offers. Each is a file or two that
    // nothing asks for alone, and by who imports them they were twenty
    // requests of every document, the sign-in page's included.
    {
      name: 'document-parts',
      test: /[\\/]packages[\\/]web[\\/](?:ui[\\/]src[\\/](?:hooks[\\/]use-(?:exit|modal-layer|opens-answered|eased-arrival)|components[\\/](?:toast|button|dialog|dropdown-menu|sheet|alert-dialog|resource-state|admin[\\/]dialog))|runtime[\\/]src[\\/](?:surfaces[\\/](?:registry|component-boundary|slot-reference|surfaces)|feedback[\\/](?:ProblemReference|Problem|problem-number|load-failure)|document[\\/]document-title))\.tsx?$/,
      priority: 3,
      includeDependenciesRecursively: false,
    },
    // The parts of a form, in two: what the sign-in page draws as well, and
    // what only the pages behind it do.
    {
      name: 'form-inputs',
      test: /[\\/]packages[\\/]web[\\/]ui[\\/]src[\\/]components[\\/](?:input|checkbox|label)\.tsx$/,
      priority: 3,
      includeDependenciesRecursively: false,
    },
    {
      name: 'form-parts',
      test: /[\\/]packages[\\/]web[\\/]ui[\\/]src[\\/](?:lib[\\/]instant|components[\\/](?:field|separator|empty-field|radio-group|textarea|count|select|switch|stepper|alert|admin[\\/](?:async|field)))\.tsx?$/,
      priority: 3,
      includeDependenciesRecursively: false,
    },
    // What a page of settings is laid out with: its cards, their lines and the
    // marks and ticks in them. They come together or not at all.
    {
      name: 'screen-parts',
      test: /[\\/]packages[\\/]web[\\/]ui[\\/]src[\\/]components[\\/]screen[\\/](?:card|def-list|field|marks|panel|rail|surface-styles|table-columns|ticks)\.tsx?$/,
      priority: 3,
      includeDependenciesRecursively: false,
    },
    // What a page with contents beside a sheet is laid out with: the sheet and
    // its head, its tabs, the field it is searched in and the mark that says
    // it follows what happens.
    {
      name: 'page-parts',
      test: /[\\/]packages[\\/]web[\\/]ui[\\/]src[\\/]components[\\/](?:folio[\\/][A-Za-z.-]+|tabs|search-field|live-mark|more-menu|admin[\\/]page)\.tsx?$/,
      priority: 3,
      includeDependenciesRecursively: false,
    },
    // The rail beside a page: what it is laid with, how it folds away, the way
    // out of what it belongs to, and how a list in it is scrolled by hand and
    // takes in what has joined it.
    {
      name: 'rail-parts',
      test: /[\\/]packages[\\/]web[\\/]ui[\\/]src[\\/](?:components[\\/]rail[\\/][A-Za-z.-]+|hooks[\\/]use-(?:hand-scroll|joins))\.tsx?$/,
      priority: 3,
      includeDependenciesRecursively: false,
    },
    // The product's ring, and what stands under it where a list has nothing
    // in it: every list may come to that, those of pages without a sheet too.
    // How things come onto a page and go over to one another stands with them.
    {
      name: 'ring',
      test: /[\\/]packages[\\/]web[\\/]ui[\\/]src[\\/](?:lib[\\/]entrance|hooks[\\/]use-sliding-mark|components[\\/](?:ring|nothing))\.tsx?$/,
      priority: 3,
      includeDependenciesRecursively: false,
    },
    // The assistant's place beside every page: whether it is there, and what
    // it is asked with. What it shows is fetched when it is opened.
    {
      name: 'assistant-frame',
      test: /[\\/]packages[\\/]plugins[\\/]infra[\\/](?:assistant[\\/]src[\\/](?:errors|input|view|api|client[\\/](?:api|access|dock|dock-state))|llm[\\/]src[\\/](?:tenant-errors|api))\.ts$/,
      priority: 3,
      includeDependenciesRecursively: false,
    },
    // What stands over every page of a round and beside it: where the round
    // is in its timeline, how long is left, the word that something changed,
    // and what waits on the reader, told beside the pages of the rail. The
    // whole timeline and what each stage allows open from there, and are
    // fetched then.
    {
      name: 'round-frame',
      test: /[\\/]assessment[\\/]core[\\/]src[\\/]client[\\/](?:batch[\\/](?:flow|flow-request|front-says|here|when|use-now|absence|capabilities|deadline-clock|admin-alerts|admin-alert-reads|BatchScreen)|desk[\\/](?:Unreadable|DeskBadge)|overview-reads|phase-alarm|live|roster[\\/]live-settle|review[\\/]QueueBadge)\.tsx?$/,
      priority: 3,
      includeDependenciesRecursively: false,
    },
    // What a round allows and until when: said at the head of its rail, on its
    // front page and beside the name of every page something is done on. The
    // whole timetable opens from there, and is fetched then.
    {
      name: 'round-times',
      test: /[\\/]assessment[\\/]core[\\/]src[\\/]client[\\/](?:times[\\/](?!TimesWindow)[A-Za-z.-]+|phase[\\/]operation-words)\.tsx?$/,
      priority: 3,
      includeDependenciesRecursively: false,
    },
    // How a round is marked wherever it is named: its state and its zone.
    // The list of rounds and the bar over every page of one draw them all;
    // a page that asks only what state it is in stands under that bar.
    {
      name: 'batch-marks',
      test: /[\\/]assessment[\\/]core[\\/]src[\\/]client[\\/](?:batch[\\/](?:standing|zone|zone-label|BatchZone)|review[\\/]stage-words)\.tsx?$/,
      priority: 3,
      includeDependenciesRecursively: false,
    },
    // How a moment, a length of time and a place in a list are read: small
    // leaves that a page wants whether or not it draws a table.
    {
      name: 'readings',
      test: /[\\/]packages[\\/]web[\\/](?:runtime[\\/]src[\\/]document[\\/](?:when|span-words)|table[\\/]src[\\/](?:place|points))\.ts$/,
      priority: 3,
      includeDependenciesRecursively: false,
    },
    // The field something is looked for in, the words that were found, the hint
    // a key gives and the few other leaves of a line. The table draws some of
    // them, and most of the pages that draw one have no table at all.
    {
      name: 'line-parts',
      test: /[\\/]packages[\\/]web[\\/](?:table[\\/]src[\\/](?:Marked|Seek)|ui[\\/]src[\\/](?:components[\\/](?:ai-mark|few|folded|hints|icon-key|kind-icon)|hooks[\\/]use-settled|lib[\\/](?:generated|initials)))\.tsx?$/,
      priority: 4,
      includeDependenciesRecursively: false,
    },
    // What larger work is done in: a page with a rail of its own and a second
    // sheet beside it, the window one of many is chosen in, and what is
    // written and put in order where it stands.
    {
      name: 'work-parts',
      test: /[\\/]packages[\\/]web[\\/]ui[\\/]src[\\/](?:components[\\/](?:choose-window|column-handle|sheets|work-frame|written)|hooks[\\/]use-order)\.tsx?$/,
      priority: 3,
      includeDependenciesRecursively: false,
    },
    // The units of an organization as a tree that is read down and searched:
    // the contents of a page, and the field a unit is chosen in. A page may
    // have the one without any table.
    {
      name: 'unit-tree',
      test: /[\\/]packages[\\/]web[\\/]table[\\/]src[\\/](?:use-unit-tree|unit-ticks|Unit[A-Za-z]+)\.tsx?$/,
      priority: 4,
      includeDependenciesRecursively: false,
    },
    // Choosing people from a directory, which opens over a page and stands on none.
    {
      name: 'people-choosing',
      test: /[\\/]packages[\\/]web[\\/]table[\\/]src[\\/](?:PeoplePicker|use-choosing|choosing)\.tsx?$/,
      priority: 4,
      includeDependenciesRecursively: false,
    },
    // The table every list of the product is drawn as: its heads and what each
    // column holds, the filters, the columns to choose from and the foot. A
    // page that lists anything draws them all, and none of the others any. The
    // calendar a stretch of days is picked from comes when it is wanted.
    {
      name: 'data-table',
      test: /[\\/]packages[\\/]web[\\/](?:table[\\/]src[\\/](?!place\.|points\.|Marked\.|Seek\.|use-find\.|unit-lines\.|DayFields\.)[A-Za-z-]+|ui[\\/]src[\\/](?:components[\\/]column-edge|hooks[\\/]use-(?:reorder|column-widths)))\.tsx?$/,
      priority: 3,
      includeDependenciesRecursively: false,
    },
    // What the pages that list what a round holds add to it: the questions
    // beside the table and how a claim stands. The outline a page of a round
    // waits in stands apart, with the two leaves of the table that pages
    // without one use and the way back from a page that is under another.
    {
      name: 'round-lists',
      test: /[\\/]assessment[\\/]core[\\/]src[\\/]client[\\/](?:contents[\\/](?!BackToContents\.|use-step-into\.)[A-Za-z-]+|review[\\/]desk[\\/]NothingHere|round-claims[\\/](?:Worth|standing|to-check))\.tsx?$/,
      priority: 3,
      includeDependenciesRecursively: false,
    },
    {
      name: 'round-outline',
      test: /[\\/](?:assessment[\\/]core[\\/]src[\\/]client[\\/](?:outline[\\/][A-Za-z]+|contents[\\/](?:BackToContents|use-step-into))|web[\\/]table[\\/]src[\\/](?:use-find|unit-lines))\.tsx?$/,
      priority: 3,
      includeDependenciesRecursively: false,
    },
    // An entry in two parts, for they are not wanted together: how one
    // reads and what it is worth, which every page of a round asks for, and
    // what a page that takes or settles entries adds: the words for what is
    // wrong with one, its files and the values it was determined as. Pooled
    // as one they brought the entry form's messages to pages that have no
    // entry form.
    {
      name: 'entry-shape',
      test: /[\\/]assessment[\\/]core[\\/]src[\\/](?:entry[\\/](?:summary|identity|required)|item[\\/]display|client[\\/]entry[\\/]model)\.ts$/,
      priority: 3,
      includeDependenciesRecursively: false,
    },
    {
      name: 'entry-parts',
      test: /[\\/]assessment[\\/]core[\\/]src[\\/]client[\\/](?:entry[\\/](?:issues|refusals|recognition-values|attachment-files|upload|AttachmentScope|RecognitionValues)|items[\\/]Choice)\.tsx?$/,
      priority: 3,
      includeDependenciesRecursively: false,
    },
    // A claim as every list of claims shows it: its state, its ring, its name
    // and what it waits for. What opens one is fetched when one is opened.
    {
      name: 'claim-shape',
      test: /[\\/]assessment[\\/]core[\\/]src[\\/](?:phase[\\/]taking|client[\\/](?:claims[\\/](?:model|words|state-words|owed|activity|ClaimName|ClaimRing|ActMark|own[\\/]window)|desk[\\/](?:stages|tasks)))\.tsx?$/,
      priority: 3,
      includeDependenciesRecursively: false,
    },
    // What a value may be and how it reads, without what checks one: the
    // pattern engine that brings is some 150 KB, for the pages that check.
    {
      name: 'value-shape',
      test: /[\\/]packages[\\/]core[\\/]value-schema[\\/]src[\\/](?:profile|decimal|display|convert)\.ts$/,
      priority: 3,
      includeDependenciesRecursively: false,
    },
    // The small half of the motion library, which hands what moves to the
    // browser and is all that a page is brought in with (@qualy/ui/enters):
    // three kilobytes, for pages that would carry forty with the rest of it.
    // It is named file by file, for nothing in it to lean on what is not.
    {
      name: 'motion-mini',
      test: ofMotionMini,
      priority: 4,
      includeDependenciesRecursively: false,
    },
    {
      name: 'motion',
      // Include the motion/react facade rather than serving its re-export
      // as a separate request in addition to the implementation it names.
      test: /[\\/]node_modules[\\/](?:motion|framer-motion|motion-dom|motion-utils)[\\/]/,
      priority: 3,
      includeDependenciesRecursively: false,
    },
    // The icons in two pools. Each is a few hundred bytes, and pooled
    // by which entries draw it every icon was a chunk of its own: 51
    // of the 53 that held one were under 2 KB, and they were a fifth
    // of what the batch overview asked for. One pool of them all went
    // into the boot, since the boot draws a few, and cost every first
    // load, sign-in included, 7 KB Brotli more. So the icons the boot
    // draws (`$initial`) pool by themselves and the rest pool apart:
    // the boot is what it was, and a page pays one request where it
    // paid twenty. An icon imports only the library's own factory and
    // React, so neither pool closes a ring.
    {
      name: 'boot-icons',
      test: /[\\/]node_modules[\\/]lucide-react[\\/]/,
      tags: ['$initial'],
      priority: 5,
      includeDependenciesRecursively: false,
    },
    {
      name: 'icons',
      test: /[\\/]node_modules[\\/]lucide-react[\\/]/,
      priority: 4,
      includeDependenciesRecursively: false,
    },
    // The widget library in one pool. Its modules import one another in
    // rings - a context made in one file and read in the next - which
    // an ESM graph tolerates module by module but not chunk by chunk:
    // pooled below by which entries reach them, they landed in two
    // chunks that import each other, and whichever ran second read
    // the first's `var`s before that chunk had run. The shell threw
    // before it drew, in production only; nothing that fetches the
    // bundle without executing it could see it. One pool, no ring.
    // Less the date pickers, which no first screen draws: pooled with
    // the rest, every page's first load carried them. They import
    // the widgets and nothing imports them back, so the two pools
    // form no ring.
    {
      name: 'dates',
      test: /[\\/]node_modules[\\/]@mantine[\\/]dates[\\/]/,
      priority: 3,
      // what they import stays with the widgets, which every screen has
      includeDependenciesRecursively: false,
    },
    {
      name: 'widgets',
      test: /[\\/]node_modules[\\/]@mantine[\\/]/,
      priority: 2,
    },
    // The compiled messages (docs/adr/0011-i18n-paraglide.md): one
    // module per message, each where the code that says it is. One a
    // single entry says stays in that entry's chunk; one several say
    // is pooled by which entries say it, and the pools under the
    // threshold join their nearest neighbour - otherwise every
    // combination of pages became a chunk of a few hundred bytes. A
    // message imports nothing that imports it back, so pooling them
    // can close no ring.
    //
    // The messages the boot says pool apart first. Merging picks a
    // neighbour by size, not by who reads it, and the boot's pool
    // was one: the first screen every visitor loads,
    // the sign-in page included, carried the account, people picker
    // and user administration messages with it.
    {
      name: 'boot-messages',
      test: /[\\/]\.qualy[\\/](?:i18n(?:-profiles)?[\\/]|messages\.js$)/,
      tags: ['$initial'],
      priority: 2,
      minShareCount: 2,
      includeDependenciesRecursively: false,
    },
    // The words the platform says itself are one small pool: they are said by
    // whoever draws a dialog or a list, so every page wants some of them. The
    // words of its table are not among them: only a page with one says those.
    // The rest pool by the package they belong to, and are merged only within
    // it: merged by size alone, a page of the organization carried twenty
    // kilobytes of what assessments say, and moving a message in one plugin
    // moved what the pages of another weigh.
    {
      name: 'platform-messages',
      test: /[\\/]paraglide[\\/]messages[\\/]qualy_web_(?!table_)/,
      priority: 1,
      minShareCount: 2,
      includeDependenciesRecursively: false,
    },
    // What the frame of a round, its front page and the page of all rounds say
    // is one pool of its own. Left with the rest, a word of theirs sits in
    // whichever pool is nearest in size, and that is another one with every
    // few messages somebody adds: the front page of a round fetched a hundred
    // and eleven messages of the claims for one of its own, and nine kilobytes
    // more than the day before, though nothing on it had changed.
    {
      name: 'front-messages',
      test: FRONT_WORDS,
      priority: 2,
      minShareCount: 2,
      includeDependenciesRecursively: false,
    },
    {
      name: (id) => `messages-${messageOwner(id)}`,
      test: /[\\/]\.qualy[\\/](?:i18n(?:-profiles)?[\\/]|messages\.js$)/,
      priority: 1,
      minShareCount: 2,
      entriesAware: true,
      entriesAwareMergeThreshold: MESSAGE_POOL_BYTES,
      includeDependenciesRecursively: false,
    },
    // The dust the automatic splitter leaves: an icon re-export, a
    // one-line wrapper, `cn`. Reached by two page chunks, each became
    // a chunk. `entriesAware` keeps the pooling honest - modules are
    // grouped by WHICH entries reach them, so a page still does not
    // download another page's code.
    //
    // The kilobyte ceiling is what keeps this from becoming a vendor
    // chunk. Raise it and larger shared modules pool with the boot
    // graph, which buys the saved requests with first paint: measured
    // at 4 KB the boot wave costs 600 ms more.
    //
    // Pools are NOT merged into a neighbour, however small. Merging
    // (it was 48 KB) is what produced both failures of v0.1.0-rc.2 and
    // rc.3: two sets of chunks that imported one another, one of which
    // broke every page after sign-in for a browser that fetched them
    // in the other order, and the shell's one-kilobyte modules folded
    // into the formula editor's chunk, so every first screen carried
    // the editor's 2.7 MB. It moves with the code, too - measured on
    // one tree, 4 KB and 8 KB each left a ring and 8 KB brought the
    // editor back. Unmerged, the first screen is 394 KB compressed
    // instead of 1124, for 25 files instead of 16, and a page asks
    // for a median of 28 more instead of 9: requests that HTTP/2
    // sends side by side on one connection, which is how production
    // is served. qualyChunkGraph fails the build on either
    // failure, so trading requests back for bytes is a measurement
    // and a green build, not a guess.
    {
      name: 'shared',
      // Let tiny pools follow automatic chunking instead of turning
      // a constant into its own request. Keep larger pools unmerged.
      minSize: 512,
      minShareCount: 2,
      maxModuleSize: 1024,
      entriesAware: true,
      entriesAwareMergeThreshold: 0,
    },
  ],
}
