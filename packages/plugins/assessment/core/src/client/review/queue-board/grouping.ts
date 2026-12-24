import * as m from '#messages'

/** what the queue is laid out by */
export type Grouping = 'item' | 'person' | 'time'

export const indexLabel = (grouping: Grouping) =>
  grouping === 'person'
    ? m.review_masterPeople()
    : grouping === 'time'
      ? m.review_masterDays()
      : m.review_masterItems()
