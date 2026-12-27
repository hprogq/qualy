'use client'

import type { CSSProperties } from 'react'
import { Toaster as Sonner, toast } from 'sonner'

// The stack toasts are drawn in, with the library that keeps it: fetched once
// a page is there (toast.tsx), since no page opens with one.
//
// No close button: these say what already happened and leave on their own, so
// dismissing one saves nobody anything, and sonner puts it over the first
// characters of the line it is meant to help you read.

export function ToastStack() {
  return (
    <Sonner
      position="top-center"
      // the viewer's theme is on the document already, and sonner's own
      // theme prop would fight it
      theme="system"
      // sonner's own surface, told to use this application's: without it the
      // library paints its own greens and reds, which belong to no palette
      // here and read as a banner rather than a remark
      style={
        {
          '--normal-bg': 'var(--q-surface-elevated)',
          '--normal-text': 'var(--q-foreground)',
          '--normal-border': 'var(--q-border)',
        } as CSSProperties
      }
      toastOptions={{ duration: 4000 }}
    />
  )
}

export { toast }
