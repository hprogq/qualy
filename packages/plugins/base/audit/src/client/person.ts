import { useObjectVisit } from '@qualy/web-runtime'

/** what the trail calls a person when one is what something was done to, and their page is about */
export const PERSON = 'auth.user'

/** goes to somebody's page, where this reader has one of them */
export const useOpenPerson = () => {
  const visit = useObjectVisit()
  return (id: string) => visit({ type: PERSON, id })?.()
}
