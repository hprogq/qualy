'use client'
import { ApplicationFront } from '@qualy/web-runtime/application-front'

/** what is made once and used by many rounds: its pages, as the first page of a phone */
export default function LibraryFront() {
  return <ApplicationFront application="library/main" />
}
