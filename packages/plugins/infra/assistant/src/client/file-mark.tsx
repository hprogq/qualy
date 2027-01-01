import {
  FileIcon,
  FileJsonIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  FileTypeIcon,
  ImageIcon,
  PresentationIcon,
} from 'lucide-react'

const MARKS: Readonly<Record<string, typeof FileIcon>> = {
  md: FileTypeIcon,
  markdown: FileTypeIcon,
  csv: FileSpreadsheetIcon,
  json: FileJsonIcon,
  txt: FileTextIcon,
  pdf: FileTextIcon,
  doc: FileTypeIcon,
  docx: FileTypeIcon,
  xls: FileSpreadsheetIcon,
  xlsx: FileSpreadsheetIcon,
  ppt: PresentationIcon,
  pptx: PresentationIcon,
  png: ImageIcon,
  jpg: ImageIcon,
  jpeg: ImageIcon,
  webp: ImageIcon,
}
/** the mark a file goes by, told by its name */
export const fileMark = (name: string, size = 16) => {
  const Mark = MARKS[name.slice(name.lastIndexOf('.') + 1).toLowerCase()] ?? FileIcon
  return <Mark size={size} strokeWidth={1.7} aria-hidden />
}
export const sizeOf = (bytes: number) =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 * 1024
      ? `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`
      : `${(bytes / 1024 / 1024).toFixed(1)} MB`
