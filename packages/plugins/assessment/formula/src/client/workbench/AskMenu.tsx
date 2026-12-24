import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { openAssistant } from '@qualy/web-runtime'
import { ChevronDownIcon } from 'lucide-react'
import * as m from '#messages'

// Things the assistant can be asked about this formula, in words: its mark is
// the assistant's own key, and nothing else's. A choice is put in the
// conversation for the author to send. They keep one place in the bar, joined
// to that key while it stands here and on their own once it has gone up to the
// shell's bar; a phone finds them in the page's own menu.

const styles = stylex.create({
  // the right half of the capsule, its outer end as round as the whole
  half: { width: 30, borderRadius: '0 999px 999px 0' },
})

const ASKS = [
  ['check', m.ask_check, m.ask_checkPrompt],
  ['examples', m.ask_examples, m.ask_examplesPrompt],
  ['explain', m.ask_explain, m.ask_explainPrompt],
] as const

export interface Askable {
  readonly id: string
  readonly name: string
  readonly draftRevision: number
  /** the assistant reads the draft as it was last saved */
  readonly dirty: boolean
}

export const AskItems = ({ id, name, draftRevision, dirty }: Askable) => (
  <>
    {dirty ? <DropdownMenuLabel>{m.ask_savedOnly()}</DropdownMenuLabel> : null}
    {ASKS.map(([ask, label, prompt]) => (
      <DropdownMenuItem
        key={ask}
        data-testid={`formula-ask-${ask}`}
        disabled={dirty}
        onSelect={() =>
          openAssistant(prompt(), [{ type: 'formula', id, name, version: String(draftRevision) }])
        }
      >
        {label()}
      </DropdownMenuItem>
    ))}
  </>
)

export function AskMenu({ joined, ...formula }: Askable & { readonly joined: boolean }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {joined ? (
          <Button
            variant="ghost"
            size="icon-sm"
            data-testid="formula-ask"
            title={m.ask_menu()}
            aria-label={m.ask_menu()}
            className={stylex.props(styles.half).className}
          >
            <ChevronDownIcon aria-hidden />
          </Button>
        ) : (
          <Button variant="ghost" size="sm" data-testid="formula-ask">
            {m.ask_menu()}
            <ChevronDownIcon aria-hidden />
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <AskItems {...formula} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
