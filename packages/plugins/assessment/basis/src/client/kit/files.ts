import { FileImageIcon, FileSpreadsheetIcon, FileTextIcon } from 'lucide-react'
import { toast } from '@qualy/ui/toast'
import * as m from '#messages'

// What can be told of a file by its name and its size, before anybody opened it.

/** a file larger than this is not opened by the server */
export const FILE_MOST = 20 * 1024 * 1024

/** how large a file is, as short as it is said */
export const sizeWords = (bytes: number): string =>
  bytes < 1024 * 1024
    ? m.import_kilobytes({ size: Math.max(1, Math.round(bytes / 1024)) })
    : m.import_megabytes({ size: Math.round((bytes / 1024 / 1024) * 10) / 10 })

/** what kind of file it is, by its ending: `PDF`, `DOCX`; nothing for one without */
export const formatOf = (fileName: string): string =>
  /\.([A-Za-z0-9]{1,5})$/u.exec(fileName)?.[1]?.toUpperCase() ?? ''

/** what a file is and how large, for whoever is about to have it */
export const fileWords = (fileName: string, bytes: number): string => {
  const format = formatOf(fileName)
  const size = sizeWords(bytes)
  return format === '' ? size : m.file_about({ format, size })
}

/** what kind of file it is, by what it is called */
export const glyphOf = (name: string) =>
  /\.(?:xlsx?|csv|tsv)$/iu.test(name)
    ? FileSpreadsheetIcon
    : /\.(?:png|jpe?g|webp|heic|gif|bmp|tiff?)$/iu.test(name)
      ? FileImageIcon
      : FileTextIcon

/** those of the files that are not too large, and a word about the others */
export const smallEnough = (chosen: readonly File[]): readonly File[] => {
  const large = chosen.filter(({ size }) => size > FILE_MOST)
  if (large.length > 0) {
    toast.error(m.import_tooLarge({ names: large.map(({ name }) => name).join(m.words_and()) }))
  }
  return chosen.filter(({ size }) => size <= FILE_MOST)
}
