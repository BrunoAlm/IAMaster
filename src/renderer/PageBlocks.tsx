import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Trash2,
  Plus,
  CheckSquare,
  Type,
  Code,
  List,
  Heading,
} from 'lucide-react';
type Props = { body: string; save: (value: string) => void };
const types = [
  ['Parágrafo', ''],
  ['Título', '# '],
  ['Lista', '- '],
  ['Tarefa', '- [ ] '],
  ['Código', '~~~'],
];
const icons = [Type, Heading, List, CheckSquare, Code];
type Block = { id: string; kind: number; value: string; done: boolean };
function parse(source: string): Block[] {
  const groups = source
    .split(/(~~~[\s\S]*?~~~)/)
    .flatMap((s) => (s.startsWith('~~~') ? [s] : s.trim().split(/\n\n+|\n(?=# |- )/)))
    .filter(Boolean);
  return (groups.length ? groups : ['']).map((part) => {
    const kind = part.startsWith('~~~')
      ? 4
      : /^- \[[ xX]\] /.test(part)
        ? 3
        : part.startsWith('- ')
          ? 2
          : part.startsWith('# ')
            ? 1
            : 0;
    return {
      id: crypto.randomUUID(),
      kind,
      done: /^- \[[xX]\] /.test(part),
      value: kind === 4 ? part.slice(3, -3).trim() : part.slice(types[kind][1].length),
    };
  });
}
function serialize(blocks: Block[]) {
  return blocks
    .map((b) =>
      b.kind === 4
        ? '~~~\n' + b.value + '\n~~~'
        : (b.done && b.kind === 3 ? '- [x] ' : types[b.kind][1]) + b.value,
    )
    .join('\n\n');
}
export function PageBlocks({ body, save }: Props) {
  const [mode, change] = useState('blocks');
  const [blocks, set] = useState(() => parse(body));
  function update(next: Block[]) {
    set(next);
    save(serialize(next));
  }
  function move(i: number, d: number) {
    const next = blocks.slice();
    [next[i], next[i + d]] = [next[i + d], next[i]];
    update(next);
  }
  return (
    <div className="h-editor">
      <div className="h-row">
        {['blocks', 'raw', 'preview'].map((m, i) => (
          <button
            className={mode === m ? 'chosen' : ''}
            key={m}
            onClick={() => {
              if (mode === 'raw') set(parse(body));
              change(m);
            }}
          >
            {['Blocos', 'Markdown', 'Leitura'][i]}
          </button>
        ))}
      </div>
      {mode === 'raw' ? (
        <textarea
          aria-label="Conteúdo Markdown"
          rows={15}
          value={body}
          onChange={(ev) => save(ev.target.value)}
        />
      ) : mode === 'preview' ? (
        <div className="h-reader">
          {blocks.map((b) =>
            b.kind === 1 ? (
              <h2 key={b.id}>{b.value}</h2>
            ) : b.kind === 4 ? (
              <pre key={b.id}>{b.value}</pre>
            ) : (
              <p key={b.id}>
                {b.kind === 3 ? (b.done ? '☑ ' : '☐ ') : b.kind === 2 ? '• ' : ''}
                {b.value}
              </p>
            ),
          )}
        </div>
      ) : (
        <>
          {blocks.map((b, i) => (
            <div key={b.id} className={'h-block kind-' + b.kind}>
              <div className="h-row">
                <select
                  aria-label="Tipo do bloco"
                  value={b.kind}
                  onChange={(a) =>
                    update(
                      blocks.map((x) =>
                        x.id === b.id ? { ...x, kind: Number(a.target.value) } : x,
                      ),
                    )
                  }
                >
                  {types.map(([name], index) => (
                    <option key={name} value={index}>
                      {name}
                    </option>
                  ))}
                </select>
                <button disabled={i === 0} title="Mover acima" onClick={() => move(i, -1)}>
                  <ArrowUp />
                </button>
                <button
                  disabled={i === blocks.length - 1}
                  title="Mover abaixo"
                  onClick={() => move(i, 1)}
                >
                  <ArrowDown />
                </button>
                <button
                  title="Remover bloco"
                  onClick={() => update(blocks.filter((x) => x.id !== b.id))}
                >
                  <Trash2 />
                </button>
              </div>
              <div className="h-row">
                {b.kind === 3 && (
                  <input
                    aria-label="Concluída"
                    type="checkbox"
                    checked={b.done}
                    onChange={() =>
                      update(blocks.map((x) => (x.id === b.id ? { ...x, done: !x.done } : x)))
                    }
                  />
                )}
                <textarea
                  aria-label={'Bloco ' + (i + 1)}
                  placeholder="Escreva aqui…"
                  rows={Math.min(
                    16,
                    Math.max(2, b.value.split('\n').length + Math.floor(b.value.length / 75)),
                  )}
                  value={b.value}
                  onChange={(a) =>
                    update(blocks.map((x) => (x.id === b.id ? { ...x, value: a.target.value } : x)))
                  }
                />
              </div>
            </div>
          ))}
          <div className="h-row">
            <Plus />
            {types.map(([name], kind) => {
              const Icon = icons[kind];
              return (
                <button
                  key={name}
                  onClick={() =>
                    update([...blocks, { kind, id: crypto.randomUUID(), value: '', done: false }])
                  }
                >
                  <Icon />
                  {name}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
