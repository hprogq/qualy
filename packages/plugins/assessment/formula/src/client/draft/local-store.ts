// What the formula subsystem keeps in THIS browser, and nothing else: the
// edits to a draft that nobody has saved yet.
//
// Nothing here is authoritative: the server holds the draft everyone else
// sees. So every operation is best effort - private windows, blocked site data
// and quota refusals all read as "nothing kept", never as an error on screen.
// What does NOT belong here is a preference the first paint needs (the theme,
// the locale, the widths of an editor's columns): those stay in localStorage,
// which answers synchronously.

const DATABASE = 'qualy-formula-local'
const VERSION = 4
/** the version the drafts have had their shape since */
const DRAFTS_SINCE = 3

/**
 * Unsaved edits to a formula's draft, one row per formula and page.
 *
 * Keyed by the formula and the page that kept them: two tabs on one formula
 * each keep their own, where one row per formula went to whichever wrote
 * last and a tab that saved took the other's edits with it.
 */
export const DRAFTS = 'pageDrafts'
/** a formula's kept edits, whichever pages kept them */
export const DRAFTS_BY_FUNCTION = 'draftsByFunctionId'
let opening: Promise<IDBDatabase | null> | null = null

const database = (): Promise<IDBDatabase | null> => {
  opening ??= new Promise<IDBDatabase | null>((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') {
        resolve(null)
        return
      }
      const request = indexedDB.open(DATABASE, VERSION)
      request.onupgradeneeded = ({ oldVersion }) => {
        const db = request.result
        const kept = oldVersion >= DRAFTS_SINCE
        // what an earlier version kept otherwise is not read any more
        for (const store of [...db.objectStoreNames]) {
          if (!kept || store !== DRAFTS) db.deleteObjectStore(store)
        }
        if (kept) return
        const drafts = db.createObjectStore(DRAFTS, { keyPath: ['functionId', 'keptBy'] })
        drafts.createIndex(DRAFTS_BY_FUNCTION, 'functionId')
      }
      // Blocked means another tab still holds an older version open. This
      // request is NOT over - it stays pending and succeeds once that tab
      // lets go - so answering the caller now is right, but the connection
      // that arrives later has to be closed rather than left open with
      // nobody holding it: an unclosed one goes on blocking the next upgrade
      // forever, which is the same deadlock from the other side.
      let abandoned = false
      request.onblocked = () => {
        abandoned = true
        opening = null
        resolve(null)
      }
      request.onsuccess = () => {
        const db = request.result
        if (abandoned) {
          db.close()
          return
        }
        // Another tab wants to upgrade: let go rather than block it. Holding
        // on is what makes one stale tab enough to stop every other tab's
        // upgrade, and there is nothing here worth that - the next call
        // reopens.
        db.onversionchange = () => {
          db.close()
          opening = null
        }
        // a connection closed under us (storage cleared, the tab evicted) is
        // not one to keep handing out
        db.onclose = () => {
          opening = null
        }
        resolve(db)
      }
      request.onerror = () => {
        opening = null
        resolve(null)
      }
    } catch {
      resolve(null)
    }
  })
  return opening
}

/**
 * One transaction over the named stores, with an answer built as it runs.
 *
 * `act` fires the requests and returns a thunk read once the transaction has
 * committed - so a caller never reads a value the transaction went on to roll
 * back. A store that cannot be reached, or a transaction that aborts, answers
 * with `fallback`.
 */
export const inStores = <T>(
  stores: readonly string[],
  mode: IDBTransactionMode,
  act: (open: (name: string) => IDBObjectStore) => (() => T) | void,
  fallback: T,
): Promise<T> =>
  database().then(
    (db) =>
      new Promise<T>((resolve) => {
        if (db === null) {
          resolve(fallback)
          return
        }
        try {
          const transaction = db.transaction(stores as string[], mode)
          const answer = act((name) => transaction.objectStore(name))
          transaction.oncomplete = () => resolve(answer === undefined ? fallback : answer())
          transaction.onerror = () => resolve(fallback)
          transaction.onabort = () => resolve(fallback)
        } catch {
          resolve(fallback)
        }
      }),
  )

/**
 * Everything this browser holds for one formula.
 *
 * Called when the formula itself is deleted on the server, which is
 * permanent: leaving kept edits behind would leave work on the device that
 * nothing can reach any more and that the person believes they deleted.
 *
 * Best effort, like everything else here, and deliberately AFTER the server
 * has agreed: clearing first would take a person's crash recovery away on a
 * deletion that then failed.
 */
export const forgetFormulaLocally = (functionId: string): Promise<void> =>
  inStores(
    [DRAFTS],
    'readwrite',
    (open) => {
      const cursor = open(DRAFTS).index(DRAFTS_BY_FUNCTION).openCursor(IDBKeyRange.only(functionId))
      cursor.onsuccess = () => {
        const at = cursor.result
        if (at === null) return
        at.delete()
        at.continue()
      }
    },
    undefined,
  )
