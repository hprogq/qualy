/**
 * What somebody did with a claim that was not theirs, in the order it calls
 * for its owner: handed it back, asked for more, raised it to a second look,
 * refused it, passed it - or determined it anew after it was decided.
 */
export const VERDICTS = ['back', 'ask', 'raise', 'refuse', 'pass', 'anew'] as const
export type Verdict = (typeof VERDICTS)[number]
