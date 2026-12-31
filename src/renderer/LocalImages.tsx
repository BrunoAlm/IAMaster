import { useEffect, useState } from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { invoke } from '@tauri-apps/api/core';
import type { Account, Command, ImageSettings, Reply } from '../shared/contracts';
import { BrandSelect } from './Brand';
import { Status } from './Controls';

const defaults: ImageSettings = {
  port: null,
  checkpoint: '',
  family: 'auto',
  format: 'square',
  negative: '',
  steps: 0,
  cfg: 0,
};
const limit = (value: string, max: number) => Math.min(max, Math.max(0, Number(value) || 0));

export function LocalImages({
  account,
  command,
}: {
  account?: Account;
  command: (c: Command) => Promise<Reply>;
}) {
  const [form, setForm] = useState<ImageSettings>({ ...defaults, ...account?.image });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  async function refresh() {
    setBusy(true);
    let id = account?.id;
    if (!id) {
      const r = await command({
        type: 'account.create',
        input: { provider: 'comfyui', name: 'ComfyUI local' },
      });
      if (r.ok) id = r.createdId;
    }
    if (id) await command({ type: 'account.refresh', id });
    setBusy(false);
  }
  useEffect(() => {
    void refresh();
  }, []);
  function save(patch: Partial<ImageSettings>) {
    const image = { ...form, ...patch };
    setForm(image);
    if (account) void command({ type: 'account.patch', id: account.id, patch: { image } });
  }
  const models = account?.models ?? [];
  const missing = form.checkpoint && !models.some((m) => m.id === form.checkpoint);
  return (
    <>
      <div className="pc-summary">
        <div className="pc-row runtime">
          <Status active={!!account?.connected}>
            {account?.connected ? 'ComfyUI conectado' : 'ComfyUI offline'}
          </Status>
          <div>
            {!account?.connected && (
              <button
                className="pc-link"
                onClick={() => void invoke('comfyui_download').catch((e) => setProblem(String(e)))}
              >
                Baixar ComfyUI <ExternalLink />
              </button>
            )}
            <button className="pc-link" disabled={busy} onClick={() => void refresh()}>
              <RefreshCw /> Atualizar
            </button>
          </div>
        </div>
        {account?.connected ? (
          <small>
            {account.plan} · {account.identity}
          </small>
        ) : (
          <small>
            {account?.problem ?? 'Instale e abra o ComfyUI neste PC. Depois clique em Atualizar.'}
          </small>
        )}
        {problem && <small role="alert">{problem}</small>}
      </div>
      {account?.connected && !models.length && (
        <p role="status">
          Nenhum modelo encontrado. Coloque um arquivo .safetensors na pasta models/checkpoints do
          ComfyUI e clique em Atualizar. Com 4 GB de memória de vídeo, comece por um modelo SD 1.5.
        </p>
      )}
      {!!models.length && (
        <>
          <label>
            Modelo de imagem
            <BrandSelect
              value={form.checkpoint}
              pick={(checkpoint) => save({ checkpoint })}
              options={[
                { id: '', name: `Primeiro disponível · ${models[0].name}` },
                ...models,
                ...(missing ? [{ id: form.checkpoint, name: `${form.checkpoint} · ausente` }] : []),
              ].map((m) => ({ value: m.id, label: m.name, provider: 'comfyui' as const }))}
            />
          </label>
          <label>
            Formato
            <select
              value={form.format}
              onChange={(e) => save({ format: e.target.value as ImageSettings['format'] })}
            >
              <option value="square">Quadrado</option>
              <option value="portrait">Retrato</option>
              <option value="landscape">Paisagem</option>
            </select>
          </label>
          <label>
            O que evitar na imagem
            <input
              value={form.negative}
              maxLength={4000}
              placeholder="Ex.: blurry, low quality, watermark"
              onChange={(e) => save({ negative: e.target.value })}
            />
          </label>
          <p className="field-hint">
            Na conversa, escreva @, escolha o ComfyUI, descreva a imagem e aperte Enter. Modelos SD
            1.5 e SDXL entendem melhor descrições em inglês.
          </p>
        </>
      )}
      {account && (
        <details className="image-advanced">
          <summary>Avançado</summary>
          <label>
            Tipo do modelo
            <select
              value={form.family}
              onChange={(e) => save({ family: e.target.value as ImageSettings['family'] })}
            >
              <option value="auto">Detectar automaticamente</option>
              <option value="sd15">SD 1.5 · imagens de 512 px</option>
              <option value="sdxl">SDXL · imagens de 1024 px, mais lento</option>
            </select>
          </label>
          <label>
            Passos (0 usa 25)
            <input
              type="number"
              min={0}
              max={100}
              value={form.steps}
              onChange={(e) => save({ steps: Math.round(limit(e.target.value, 100)) })}
            />
          </label>
          <label>
            CFG (0 usa 7)
            <input
              type="number"
              min={0}
              max={30}
              step={0.5}
              value={form.cfg}
              onChange={(e) => save({ cfg: limit(e.target.value, 30) })}
            />
          </label>
          <label>
            Porta do ComfyUI
            <input
              type="number"
              min={1}
              max={65535}
              value={form.port ?? ''}
              placeholder="Automática: 8188 ou 8000"
              onChange={(e) => save({ port: Math.round(limit(e.target.value, 65535)) || null })}
            />
          </label>
          <p className="field-hint">
            Modelos Turbo, Lightning ou LCM pedem poucos passos e CFG baixo. Confira os valores na
            página do modelo.
          </p>
        </details>
      )}
    </>
  );
}
