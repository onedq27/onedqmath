import { useEffect, useId, useRef, useState } from 'react'

export interface DropdownOption {
  value: string
  label: string
  /** Optional colour key for a dot before the label (easy, medium, hard, ok). */
  tone?: string
}

interface Props {
  label: string
  options: DropdownOption[]
  value: string
  onChange: (value: string) => void
}

/** A filter dropdown with its own menu: a small label over the chosen value, and a list that opens below. */
export default function Dropdown({ label, options, value, onChange }: Props) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const id = useId()
  // room under the button when the menu opens, so a long list ends above the bottom of the screen
  const [room, setRoom] = useState<number | null>(null)
  const current = options.find((o) => o.value === value) ?? options[0]

  useEffect(() => {
    if (!open) return
    const outside = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', outside)
    return () => document.removeEventListener('mousedown', outside)
  }, [open])

  // keep the option the keyboard is on inside the scrolling list
  useEffect(() => {
    if (open) root.current?.querySelector('.dropdown-option.focus')?.scrollIntoView?.({ block: 'nearest' })
  }, [open, active])

  function show() {
    setActive(Math.max(0, options.findIndex((o) => o.value === value)))
    const bottom = button.current?.getBoundingClientRect().bottom
    setRoom(bottom === undefined ? null : Math.max(160, window.innerHeight - bottom - 18))
    setOpen(true)
  }

  function pick(v: string) {
    onChange(v)
    setOpen(false)
    button.current?.focus()
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        show()
      }
      return
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      setOpen(false)
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((a) => (a + 1) % options.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => (a - 1 + options.length) % options.length)
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      pick(options[active].value)
    } else if (e.key === 'Tab') {
      setOpen(false)
    }
  }

  return (
    <div className={`dropdown${open ? ' open' : ''}${value ? ' active' : ''}`} ref={root} onKeyDown={onKeyDown}>
      <button
        type="button"
        ref={button}
        className="dropdown-button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={id}
        aria-label={`${label}: ${current.label}`}
        onClick={() => (open ? setOpen(false) : show())}
      >
        <span className="dropdown-label">{label}</span>
        <span className="dropdown-value">
          {current.tone && <span className="dot" data-tone={current.tone} />}
          {current.label}
        </span>
        <span className="dropdown-caret" aria-hidden="true" />
      </button>
      {open && (
        <ul
          className="dropdown-menu"
          role="listbox"
          id={id}
          aria-label={label}
          style={room === null ? undefined : { maxHeight: `min(22rem, ${room}px)` }}
        >
          {options.map((o, i) => (
            <li
              key={o.value}
              role="option"
              aria-selected={o.value === value}
              className={`dropdown-option${i === active ? ' focus' : ''}`}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(o.value)}
            >
              {o.tone ? <span className="dot" data-tone={o.tone} /> : <span className="dot none" />}
              <span>{o.label}</span>
              {o.value === value && <span className="dropdown-check" aria-hidden="true">✓</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
