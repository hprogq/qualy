import {
  FileIcon,
  FileJsonIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  FileTypeIcon,
} from 'lucide-react'

const MARKS: Readonly<Record<string, typeof FileIcon>> = {
  md: FileTypeIcon,
  markdown: FileTypeIcon,
  csv: FileSpreadsheetIcon,
  json: FileJsonIcon,
  txt: FileTextIcon,
}
/** the mark a file goes by, told by its name */
export const fileMark = (name: string) => {
  const Mark = MARKS[name.slice(name.lastIndexOf('.') + 1).toLowerCase()] ?? FileIcon
  return <Mark size={16} aria-hidden />
}
export const sizeOf = (bytes: number) =>
  bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`
