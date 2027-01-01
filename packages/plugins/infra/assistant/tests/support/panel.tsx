import type { ReactNode } from 'react'
import { Effect } from 'effect'
import { page } from 'vitest/browser'
import { emptyManifest, fakeClient, renderScreen, type FakeManifest } from '@qualy/testkit/browser'
import { updateAssistant } from '@qualy/web-runtime'
import '../../../../../../apps/web/src/app.css'
import Panel from '../../src/client/Panel.tsx'
import type {
  Ability,
  ChangeEntry,
  Cited,
  Linked,
  Current,
  Entry,
  Here,
  LineEntry,
  Listed,
  StepEntry,
  Thing,
  View,
} from '../../src/view.ts'

// A server for the panel to talk to: one conversation as its reader gets it,
// which a case moves on, and one ability made up for it.

export const ID = '0193a9e2-7c4b-7d10-8f3e-1a2b3c4d5e6f'
/** the turn that is under way in it, where one is */
export const TURN = '0193a9e2-7c4b-7d10-8f3e-1a2b3c4d5e70'

export const rooms: typeof Ability.Type = {
  code: 'demo.rooms',
  name: '会议室预订',
  purpose: '查看会议室并代为预订。',
  data: ['会议室安排', '本人的预订'],
  operations: [
    { label: '预订会议室', always: false },
    { label: '取消预订', always: true },
  ],
  providers: [{ name: '服务商甲', company: '甲公司', region: '北京' }],
}

/** something to begin with, for `here` */
export const ask = (
  label: string,
  more: Partial<Here['asks'][number]> = {},
): Here['asks'][number] => ({
  ability: rooms.code,
  icon: 'box',
  label,
  says: label,
  hint: null,
  write: null,
  material: null,
  due: false,
  ...more,
})
const HERE: Here = {
  reader: '林知远',
  about: { icon: 'calendar-clock', name: '周三例会' },
  offers: '查看和预订会议室',
  asks: [ask('帮我订一间会议室'), ask('看看我这周的预订')],
}

export const booking = (name = '周三例会', more: Partial<Thing> = {}): Thing => ({
  type: 'booking',
  label: '预订',
  icon: 'calendar-clock',
  id: 'b-1',
  name,
  version: '第 3 版',
  within: null,
  ...more,
})

export const said = (
  text: string,
  files: readonly string[] = [],
): Extract<Entry, { kind: 'user' }> => ({
  kind: 'user',
  id: `said:${text}`,
  text,
  files: files.map((name) => ({ name, icon: null, object: null, kept: null })),
  on: [],
})
export const wrote = (
  text: string,
  cites: readonly Cited[] = [],
  links: readonly Linked[] = [],
): Entry => ({
  kind: 'text',
  id: `wrote:${text}`,
  text,
  cites,
  links,
})
export const step = (label: string, more: Partial<StepEntry> = {}): Entry => ({
  kind: 'step',
  id: `step:${label}`,
  state: 'done',
  label,
  outcome: null,
  object: null,
  by: null,
  ...more,
})
export const line = (more: Partial<LineEntry> = {}): LineEntry => ({
  object: booking(),
  card: null,
  facts: [
    { label: '时间', value: '周三 10:00' },
    { label: '地点', value: '大会议室' },
  ],
  outcome: null,
  state: 'waiting',
  detail: false,
  ...more,
})
/** the things of a card, which stand as the card does where nothing else was said of them */
const along = (entry: ChangeEntry): ChangeEntry => {
  const { status } = entry
  const state: LineEntry['state'] =
    status === 'pending' ? 'waiting' : status === 'done' ? 'done' : null
  const [first, ...others] = entry.lines
  const stand = (one: LineEntry) => (one.state === 'waiting' ? { ...one, state } : one)
  return { ...entry, lines: [stand(first), ...others.map(stand)] }
}
/** what a card says of one booking, or of the lines a case gives */
export type Changed = Partial<ChangeEntry> &
  Partial<Pick<LineEntry, 'object' | 'card' | 'facts' | 'detail'>>
/** a change that waits, of an operation that may be allowed for the conversation */
export const change = (
  number: number,
  { object, card, facts, detail = false, ...more }: Changed = {},
): ChangeEntry =>
  along({
    kind: 'change',
    id: `change:${String(number)}`,
    change: number,
    status: 'pending',
    operation: '修改预订',
    lines: [
      line({
        detail,
        ...(object ? { object } : {}),
        ...(card === undefined ? {} : { card }),
        ...(facts ? { facts } : {}),
      }),
    ],
    apart: false,
    words: null,
    note: '改到上午十点，仍在大会议室',
    undo: '可以在预订页恢复到修改前',
    affects: null,
    choices: ['object', 'operation'],
    component: null,
    by: null,
    under: null,
    grant: null,
    outcome: null,
    ...more,
  })

type Turn = NonNullable<View['turn']>
export const turn = (status: Turn['status'], more: Partial<Turn> = {}): Turn => ({
  id: TURN,
  status,
  broken: null,
  current: null,
  writing: null,
  ...more,
})
/** what the assistant is at, for `current` */
export const at = (label: string, more: Partial<Current> = {}): Current => ({
  label,
  object: null,
  by: null,
  operation: null,
  component: null,
  icon: 'calendar-clock',
  names: [],
  text: null,
  written: true,
  ...more,
})
const nothing: View['overview'] = {
  goal: '',
  results: [],
  decisions: [],
  sources: [],
  grants: [],
}

/** the conversation, and how a case moves it on: whatever is seen moves its revision */
export const talk = (start: Partial<Omit<View, 'conversation'>> = {}, title = '会议安排') => {
  let view: View = {
    conversation: {
      id: ID,
      title,
      titleSource: 'model',
      lastActiveAt: new Date().toISOString(),
      revision: 1,
    },
    turn: null,
    waiting: null,
    entries: [],
    overview: nothing,
    next: [],
    ...start,
  }
  return {
    now: () => view,
    go: (next: Partial<Omit<View, 'conversation'>>, conversation: { title?: string } = {}) => {
      const { revision } = view.conversation
      view = {
        ...view,
        ...next,
        conversation: { ...view.conversation, ...conversation, revision: revision + 1 },
      }
    },
    /** the change of this number, as it has come to stand */
    settle: (number: number, more: Partial<ChangeEntry>) => {
      view = {
        ...view,
        entries: view.entries!.map((entry) =>
          entry.kind === 'change' && entry.change === number ? along({ ...entry, ...more }) : entry,
        ),
        conversation: { ...view.conversation, revision: view.conversation.revision + 1 },
      }
    },
    /** what is the same as at the revision asked from is left out, as the server does it */
    read: ({ query }: { query: { since?: string } }) =>
      Effect.sync(() =>
        query.since === String(view.conversation.revision)
          ? { ...view, entries: null, overview: null }
          : view,
      ),
  }
}
export type Talk = ReturnType<typeof talk>

type Screen = Parameters<typeof renderScreen>[0]
/** the panel beside `children`, over that conversation; what a case answers itself comes last */
export const show = (
  of: Talk,
  {
    open = [rooms.code],
    here,
    manifest,
    assistant,
    llmFeatures,
    client,
    children = <Panel />,
    ...screen
  }: Partial<Omit<Screen, 'client' | 'children'>> & {
    /** the abilities that can be used, by their codes */
    readonly open?: readonly string[]
    /** what the page they have open comes to */
    readonly here?: Partial<Here>
    readonly manifest?: Partial<FakeManifest>
    readonly assistant?: Record<string, unknown>
    readonly llmFeatures?: Record<string, unknown>
    readonly client?: Record<string, Record<string, unknown>>
    readonly children?: ReactNode
  } = {},
) =>
  renderScreen({
    client: fakeClient({
      ...client,
      app: { getManifest: () => Effect.succeed({ ...emptyManifest(), ...manifest }) },
      llmFeatures: {
        notice: () => Effect.succeed({ seen: true, tips: [], digest: 'v' }),
        ...llmFeatures,
      },
      assistant: {
        listAbilities: () =>
          Effect.succeed({
            visible: open.length > 0,
            open,
            kinds: [{ type: 'booking', label: '预订', icon: 'calendar-clock' }],
            materials: [{ id: 'rooms/rules', icon: 'scroll-text', label: '会议室公约' }],
            allowed: [],
          }),
        getHere: () => Effect.succeed({ ...HERE, ...here }),
        listConversations: () =>
          Effect.sync(() => ({
            items: [
              {
                ...of.now().conversation,
                waits: 0,
              } satisfies typeof Listed.Type,
            ],
            nextCursor: null,
          })),
        createConversation: () => Effect.succeed({ id: ID }),
        sendMessage: () => Effect.succeed({ id: ID }),
        getConversation: of.read,
        ...assistant,
      },
    }),
    ...screen,
    children,
  })

/** opens the panel on that conversation, from its history */
export const resume = async (of: Talk) => {
  updateAssistant({ open: true })
  await page.getByRole('button', { name: /，对话历史$/ }).click()
  await page
    .getByTestId('assistant-history')
    .getByRole('button', { name: new RegExp(`^${of.now().conversation.title}`) })
    .click()
}
/** what is on the screen besides the panel keeps its place in the module; a case leaves none of it */
export const putAway = () =>
  updateAssistant({
    open: false,
    request: undefined,
    review: undefined,
    report: undefined,
  })
