import { useState, type ChangeEvent, type KeyboardEvent, type RefObject } from 'react';
import { insertMention, mentionMenu, type Mention, type Tool } from '../shared/mentions';
import { BrandIcon } from './Brand';

function ToolIcon({ tool }: { tool: Tool }) {
  return tool.brand ? (
    <BrandIcon brand={tool.brand} />
  ) : (
    <BrandIcon provider={tool.provider!} model={tool.model} />
  );
}

/** Menu do arroba no campo de mensagem. O foco fica sempre no texto. */
export function useMentions({
  draft,
  tools,
  input,
  edit,
}: {
  draft: string;
  tools: Tool[];
  input: RefObject<HTMLTextAreaElement | null>;
  edit: (text: string) => void;
}) {
  const [caret, setCaret] = useState(0);
  const [at, setAt] = useState(0);
  const [closed, setClosed] = useState(true);
  const menu = closed ? null : mentionMenu(draft, caret, tools);
  const active = menu ? Math.min(at, menu.options.length - 1) : 0;
  const write = (text: string, position: number) => {
    edit(text);
    setCaret(position);
    setAt(0);
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(position, position);
    });
  };
  const pick = (tool: Tool) => {
    if (!menu) return;
    const next = insertMention(draft, menu.start, caret, tool, tools);
    setClosed(true);
    write(next.text, next.caret);
  };
  return {
    menu,
    active,
    pick,
    aria: {
      'aria-autocomplete': 'list' as const,
      'aria-controls': menu ? 'mention-menu' : undefined,
      'aria-activedescendant': menu ? `mention-${active}` : undefined,
    },
    open() {
      const from = input.current?.selectionStart ?? draft.length;
      const before = draft.slice(0, from);
      const start = before + (/\S$/.test(before) ? ' @' : '@');
      setClosed(false);
      write(start + draft.slice(from), start.length);
    },
    changed(e: ChangeEvent<HTMLTextAreaElement>) {
      const position = e.target.selectionStart;
      // Depois do Esc, só um novo arroba abre o menu outra vez.
      if (e.target.value[position - 1] === '@') setClosed(false);
      setCaret(position);
      setAt(0);
    },
    moved() {
      if (input.current) setCaret(input.current.selectionStart);
    },
    /** Verdadeiro quando a tecla foi usada pelo menu. */
    key(e: KeyboardEvent) {
      if (!menu || e.nativeEvent.isComposing) return false;
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (step) setAt((active + step + menu.options.length) % menu.options.length);
      else if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) pick(menu.options[active]);
      else if (e.key === 'Escape') setClosed(true);
      else return false;
      e.preventDefault();
      return true;
    },
  };
}

export function MentionPanel({
  mentions: { menu, active, pick },
  mention,
}: {
  mentions: ReturnType<typeof useMentions>;
  mention: Mention | null;
}) {
  if (menu)
    return (
      <div className="mention-menu" id="mention-menu" role="listbox" aria-label="Ferramentas">
        {menu.options.map((tool, i) => (
          <div
            key={tool.id}
            id={`mention-${i}`}
            role="option"
            aria-selected={i === active}
            ref={(el) => {
              if (i === active) el?.scrollIntoView({ block: 'nearest' });
            }}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => pick(tool)}
          >
            <ToolIcon tool={tool} />
            <span>{tool.label}</span>
            <small>{tool.detail}</small>
          </div>
        ))}
      </div>
    );
  if (!mention) return null;
  return (
    <div className="mention-target" role="status">
      <ToolIcon tool={mention.tool} />
      <span>
        Enter: <strong>{mention.tool.label}</strong>
      </span>
      <small>{mention.tool.detail}</small>
    </div>
  );
}
