import { compareDraft, draftRevision, readDraft } from '../../src/client/local-store.ts'

/** Words an earlier sitting left in this browser, in place of whatever it held. */
export const leaveDraft = async (
  id: string,
  value: unknown,
  revision: string = draftRevision(),
): Promise<void> => {
  const held = await readDraft(id)
  await compareDraft(id, value, {
    expected: held?.revision ?? null,
    writer: 'earlier-sitting',
    revision,
  })
}
