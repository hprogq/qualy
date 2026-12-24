import { Refused, attend } from '../../src/server/attend.ts'

let jobs = 0

/** does as it is told, and what a real one never should */
attend<{ readonly do: string; readonly times?: number }>(async (request, say) => {
  jobs += 1
  switch (request.do) {
    case 'say which job this is':
      say(jobs)
      return
    case 'count':
      for (let at = 0; at < (request.times ?? 1); at += 1) say(at)
      return
    case 'hang':
      say('before')
      for (;;) continue
    case 'refuse':
      throw new Refused('not that')
    case 'throw':
      throw new TypeError('a defect')
    case 'leave':
      process.exit(3)
      break
    case 'leave later':
      setTimeout(() => process.exit(3), 20)
      return
    case 'hoard': {
      const all: string[][] = []
      for (;;)
        all.push(Array.from({ length: 10_000 }, (_, at) => `${String(at)} ${String(all.length)}`))
    }
  }
})
