import { compileHelp, help, only } from '@qualy/plugin-ui-registry/help'
import { literal } from '@qualy/text'

// How the made-up business is used: one way that is everybody's, one that
// wants a permission nobody here has, and one of a page that is hidden.

export const BOOKING_HELP = 'rooms/how-to-book'
export const helpLayer = compileHelp([
  {
    pluginId: 'rooms',
    value: {
      id: BOOKING_HELP,
      title: literal('预订会议室'),
      pages: ['rooms/list', 'rooms/booking'],
      ask: literal('怎样预订会议室？'),
      body: help`On [the list](page:rooms/list) press ${literal('新建预订')}.
${only('rooms.administer')`- ${literal('关闭')} closes a room.`}
${only('assistant.use', 'rooms.administer')`- Ask here for a free one.`}`,
    },
  },
  {
    pluginId: 'rooms',
    value: {
      id: 'rooms/how-to-close',
      title: literal('关闭会议室'),
      pages: ['rooms/list'],
      permissions: ['rooms.administer'],
      ask: literal('怎样关闭会议室？'),
      body: help`Nobody here may.`,
    },
  },
  {
    pluginId: 'rooms',
    value: {
      id: 'rooms/administration',
      title: literal('管理会议室'),
      pages: ['rooms/admin'],
      body: help`Nobody here sees it.`,
    },
  },
])
