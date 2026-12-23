import { Check, Monitor, Moon, Sun, X, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { applyTheme, savedTheme, type Theme } from './theme';

export function DialogHeader({
  title,
  icon: Icon,
  close,
}: {
  title: string;
  icon: LucideIcon;
  close: () => void;
}) {
  return (
    <header className="dialog-head">
      <span className="symbol">
        <Icon />
      </span>
      <h2 id="dialog-title">{title}</h2>
      <button type="button" className="modal-close icon-button" onClick={close} aria-label="Fechar">
        <X />
      </button>
    </header>
  );
}

export function Status({ active, children }: { active: boolean; children: string }) {
  return (
    <span className="status-badge" data-active={active}>
      {children}
    </span>
  );
}

const themes = [
  { id: 'system', title: 'Windows', icon: Monitor },
  { id: 'light', title: 'Claro', icon: Sun },
  { id: 'dark', title: 'Escuro', icon: Moon },
] as const;

export function ThemeSetting() {
  const [theme, setTheme] = useState<Theme>(savedTheme);
  return (
    <fieldset className="theme-choice">
      <legend>Aparência</legend>
      <div>
        {themes.map(({ id, title, icon: Icon }) => (
          <label key={id}>
            <input
              type="radio"
              name="theme"
              value={id}
              checked={theme === id}
              onChange={() => {
                applyTheme(id);
                setTheme(id);
              }}
            />
            <span className={'theme-sample ' + id} aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <span>
              <Icon />
              {title}
              {id === theme && <Check />}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
