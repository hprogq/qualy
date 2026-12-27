/** one trailing newline ends a text rather than starting a line of it */
export const linesOf = (source: string): readonly string[] => source.replace(/\n$/, '').split('\n')
