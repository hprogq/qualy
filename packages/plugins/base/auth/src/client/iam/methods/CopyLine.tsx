import { useEffect, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { CheckIcon, CopyIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import * as m from '#messages'

const styles = stylex.create({
  label: { marginBlockEnd: 7, fontSize: 14, fontWeight: 500 },
  line: {
    display: 'flex',
    boxSizing: 'border-box',
    minHeight: 38,
    alignItems: 'center',
    gap: 10,
    paddingBlock: 4,
    paddingInline: '12px 6px',
    borderRadius: 8,
    backgroundColor: tokens.surfaceInset,
    boxShadow: `inset 0 0 0 1px ${tokens.divider}`,
  },
  // an address is one long word: it breaks wherever it has to, and is copied whole
  value: {
    minWidth: 0,
    flexGrow: 1,
    fontFamily: "'SFMono-Regular', ui-monospace, Menlo, Consolas, monospace",
    fontSize: 13,
    lineHeight: '20px',
    overflowWrap: 'anywhere',
    wordBreak: 'break-all',
  },
  hint: { marginBlockStart: 6, fontSize: 13, color: tokens.mutedForeground },
})

/** a value somebody has to take elsewhere, copied whole with one press */
export function CopyLine({ label, value, hint }: { label: string; value: string; hint?: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const back = setTimeout(() => setCopied(false), 1600)
    return () => clearTimeout(back)
  }, [copied])
  return (
    <div>
      <div {...stylex.props(styles.label)}>{label}</div>
      <div {...stylex.props(styles.line)}>
        <span data-testid="copy-value" {...stylex.props(styles.value)}>
          {value}
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={m.doors_copy({ name: label })}
          data-copied={copied}
          onClick={() => {
            void navigator.clipboard.writeText(value).then(
              () => {
                setCopied(true)
                toast.success(m.common_copied())
              },
              () => toast.error(m.common_copyFailed()),
            )
          }}
        >
          {copied ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />}
        </Button>
      </div>
      {hint !== undefined && <div {...stylex.props(styles.hint)}>{hint}</div>}
    </div>
  )
}
