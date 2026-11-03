import { Search, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Input } from '@/components/ui/input'

type Props = {
  /** The current search from the URL. */
  value: string | undefined
  /** Called after the user stops typing (debounced), with undefined for empty. */
  onChange: (q: string | undefined) => void
  placeholder?: string
  label?: string
  delayMs?: number
}

/**
 * A search box for list pages. What the user types is local UI state; the
 * search itself lives in the URL (?q=), set after a short pause so we don't
 * fire a request per keystroke (CLAUDE.md rule 5).
 */
export function SearchInput({ value, onChange, placeholder, label, delayMs = 300 }: Props) {
  const { t } = useTranslation()
  const [text, setText] = useState(value ?? '')
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  // Follow the URL when it changes from outside (back button, "clear").
  const [lastValue, setLastValue] = useState(value)
  if (value !== lastValue) {
    setLastValue(value)
    setText(value ?? '')
  }

  useEffect(() => () => clearTimeout(timer.current), [])

  function update(next: string) {
    setText(next)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => onChange(next.trim() || undefined), delayMs)
  }

  return (
    <div className="relative w-full sm:max-w-xs">
      <Search
        className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden
      />
      <Input
        type="search"
        value={text}
        onChange={(e) => update(e.target.value)}
        placeholder={placeholder}
        aria-label={label ?? t('common.search')}
        className="pr-8 pl-8"
      />
      {text && (
        <button
          type="button"
          className="absolute top-1/2 right-1.5 flex size-6 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:text-foreground"
          aria-label={t('common.clearSearch')}
          onClick={() => {
            clearTimeout(timer.current)
            setText('')
            onChange(undefined)
          }}
        >
          <X className="size-4" />
        </button>
      )}
    </div>
  )
}
