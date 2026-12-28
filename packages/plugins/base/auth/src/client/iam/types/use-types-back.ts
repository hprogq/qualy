import * as commonMessages from '@qualy/web-i18n/messages'
import { useWayBack } from '@qualy/web-runtime'
import * as m from '#messages'

/** in the hand, from what is opened to the page it was opened from */
export const useTypesBack = () =>
  useWayBack({
    page: 'auth/user-types',
    by: ['type', 'view'],
    label: commonMessages.action_backTo({ name: m.types_title() }),
  })
