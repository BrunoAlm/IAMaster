import { useEffect, useState } from 'react';
import { FolderOpen, RefreshCw } from 'lucide-react';
import { invoke } from '@tauri-apps/api/core';

type Info = {
  configured: string;
  standard: string;
  active: string | null;
  free: number | null;
  size: number;
};
const gb = (n: number) =>
  `${(n / 1024 ** 3).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} GB`;
const same = (a: string, b: string) => {
  const clean = (p: string) => p.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
  return clean(a) === clean(b);
};

export function ModelFolder() {
  const [info, setInfo] = useState<Info>();
  const [target, setTarget] = useState('');
  const [copy, setCopy] = useState(true);
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');

  async function run(label: string, path = '', copyModels = false) {
    setBusy(label);
    setProblem('');
    try {
      setInfo(await invoke<Info>('ollama_folder', { path, copy: copyModels }));
      setTarget('');
    } catch (e) {
      setProblem(String(e));
    }
    setBusy('');
  }
  useEffect(() => void run('Lendo a pasta…'), []);

  async function pick() {
    try {
      const path = await invoke<string | null>('harness_pick_folder');
      if (path) setTarget(path);
    } catch (e) {
      setProblem(String(e));
    }
  }
  return (
    <section className="voice-settings" aria-label="Pasta dos modelos locais">
      <strong>Pasta dos modelos locais</strong>
      {info && (
        <>
          <p>
            {info.active ?? info.configured}
            {info.free !== null && same(info.active ?? info.configured, info.configured) && (
              <small> · {gb(info.free)} livres no disco</small>
            )}
          </p>
          {info.active === null ? (
            <p role="status">
              Pasta configurada. O Ollama está fechado ou sem modelos, então não dá para confirmar
              se ele a usa. Confira em Settings → Model location, no Ollama.
            </p>
          ) : (
            !same(info.active, info.configured) && (
              <p role="status">
                Pasta escolhida: {info.configured}. O Ollama ainda usa a pasta acima. Feche-o pelo
                ícone perto do relógio, abra de novo e clique em Verificar. Se não mudar, escolha a
                mesma pasta em Settings → Model location, no Ollama.
              </p>
            )
          )}
        </>
      )}
      {target ? (
        <>
          <p>Nova pasta: {target === 'default' ? info?.standard : target}</p>
          {!!info?.size && (
            <label>
              <input type="checkbox" checked={copy} onChange={(e) => setCopy(e.target.checked)} />{' '}
              Copiar os modelos atuais ({gb(info.size)}). Os originais não são apagados.
            </label>
          )}
          {!!info?.size && !copy && (
            <small>Os modelos atuais somem da lista até serem copiados ou baixados de novo.</small>
          )}
          <div className="message-actions">
            <button
              className="primary-button"
              disabled={!!busy}
              onClick={() => void run(copy ? 'Copiando os modelos…' : 'Salvando…', target, copy)}
            >
              Usar esta pasta
            </button>
            <button disabled={!!busy} onClick={() => setTarget('')}>
              Cancelar
            </button>
          </div>
        </>
      ) : (
        <div className="message-actions">
          <button disabled={!!busy} onClick={() => void pick()}>
            <FolderOpen />
            Escolher pasta
          </button>
          {info && !same(info.configured, info.standard) && (
            <button disabled={!!busy} onClick={() => setTarget('default')}>
              Voltar ao padrão
            </button>
          )}
          <button disabled={!!busy} onClick={() => void run('Verificando…')}>
            <RefreshCw />
            Verificar
          </button>
        </div>
      )}
      {busy && <p role="status">{busy}</p>}
      {problem && <p role="alert">{problem}</p>}
      <small>
        Vale para todo o Ollama, não só para o IAMaster. Vozes, transcrição e modelos do ComfyUI
        ficam em outras pastas.
      </small>
    </section>
  );
}
