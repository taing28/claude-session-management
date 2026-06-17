import { useEffect, useRef, useState } from 'react'

// Quick-insert chips for common flags. Value-bearing flags (e.g. -p "…") are
// typed by hand; these are the toggles/selectors people reach for most.
const COMMON = ['--model opus', '--model sonnet', '-c', '-r', '--dangerously-skip-permissions']

interface Props {
  project: { id: string; name: string; path: string; flags?: string }
  onSave: (id: string, flags: string) => void
  onClose: () => void
}

export function FlagsEditor({ project, onSave, onClose }: Props) {
  const [flags, setFlags] = useState(project.flags || '')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const addChip = (c: string) => {
    setFlags((cur) => (cur.trim() ? `${cur.trim()} ${c}` : c))
    inputRef.current?.focus()
  }

  const save = () => onSave(project.id, flags.trim())
  const preview = `claude${flags.trim() ? ' ' + flags.trim() : ''}`

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">
          Claude flags — <strong>{project.name}</strong>
        </div>
        <div className="muted modal-path">{project.path}</div>

        <label className="modal-label">
          Flags appended to <code>claude</code> for new sessions in this project
        </label>
        <input
          ref={inputRef}
          className="modal-input"
          value={flags}
          placeholder={'e.g.  --model opus -c   or   -p "summarize this repo"'}
          onChange={(e) => setFlags(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') save()
          }}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
        />

        <div className="chips">
          {COMMON.map((c) => (
            <button key={c} className="chip" type="button" onClick={() => addChip(c)}>
              + {c}
            </button>
          ))}
          {flags.trim() && (
            <button className="chip clear" type="button" onClick={() => setFlags('')}>
              clear
            </button>
          )}
        </div>

        <div className="modal-preview">
          <span className="muted">starts:&nbsp;</span>
          <code>{preview}</code>
        </div>

        <div className="modal-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="primary" onClick={save}>
            Save
          </button>
        </div>
      </div>
    </div>
  )
}
