import { CircleHelp } from 'lucide-react';
import { useId, useState } from 'react';
export function Hint({ label, children }: { label: string; children: string }) {
  const id = useId();
  const [visible, show] = useState(false);
  return (
    <span className="pc-hint" onMouseEnter={() => show(true)} onMouseLeave={() => show(false)}>
      <button
        type="button"
        aria-label={label}
        aria-describedby={id}
        onClick={() => show(true)}
        onFocus={() => show(true)}
        onBlur={() => show(false)}
        onKeyDown={(e) => {
          if (visible && e.key === 'Escape') {
            e.stopPropagation();
            show(false);
          }
        }}
      >
        <CircleHelp />
      </button>
      <span id={id} role="tooltip" hidden={!visible}>
        {children}
      </span>
    </span>
  );
}
