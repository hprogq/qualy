/** The inside of a worker that `./calls.ts` asks. */

export type FromWorker<Answer> =
  | { readonly said: 'ready' | 'absent' | 'broke' }
  | { readonly said: 'answer'; readonly answer: Answer }

/** `load` brings whatever answers; its failure is this worker's, not a request's */
export const answerCalls = <Request, Answer>(
  load: () => Promise<(request: Request) => Answer>,
): void => {
  const say = (message: FromWorker<Answer>): void => self.postMessage(message)
  const loading = load()
  self.onmessage = ({ data }: MessageEvent<Request>) => {
    void loading.then((work) => {
      try {
        say({ said: 'answer', answer: work(data) })
      } catch (error) {
        console.error(error)
        say({ said: 'broke' })
      }
    })
  }
  loading.then(
    () => say({ said: 'ready' }),
    (error: unknown) => {
      console.error(error)
      say({ said: 'absent' })
    },
  )
}
