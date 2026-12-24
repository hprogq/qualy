import fs from 'node:fs'

/**
 * Of all that runs here a helper goes first when memory runs out: a compiler
 * or a language server is started again, and whoever is waiting for a score
 * never notices. Left to itself the kernel ends whichever process is largest,
 * and with this one everything.
 */
export const expendable = (pid: number | undefined): void => {
  if (process.platform !== 'linux' || pid === undefined) return
  try {
    // what it starts in turn has the same
    fs.writeFileSync(`/proc/${String(pid)}/oom_score_adj`, '1000')
  } catch {
    // it has ended already
  }
}
