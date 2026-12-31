/// <reference types="vite/client" />
import type { ComponentProps } from 'react';
import type { Provider } from '../shared/contracts';
import { brandOf, type Brand } from '../shared/brand';
import claude from './brands/claude.svg';
import codex from './brands/codex.svg';
import comfyui from './brands/comfyui.svg';
import deepseek from './brands/deepseek.svg';
import gemma from './brands/gemma.svg';
import meta from './brands/meta.svg';
import mistral from './brands/mistral.svg';
import ollama from './brands/ollama.svg';
import qwen from './brands/qwen.svg';

const icons: Record<Brand, string> = {
  claude,
  codex,
  comfyui,
  deepseek,
  gemma,
  meta,
  mistral,
  ollama,
  qwen,
};
/** Decorativo: o nome sempre aparece ao lado. */
export function BrandIcon({ provider, model }: { provider: Provider; model?: string }) {
  const brand = brandOf(provider, model);
  // O logo do Ollama tem uma cor só e acompanha a cor do texto.
  return brand === 'ollama' ? (
    <i className="brand-icon" aria-hidden="true" style={{ maskImage: `url("${icons.ollama}")` }} />
  ) : (
    <img className={`brand-icon brand-${brand}`} alt="" src={icons[brand]} />
  );
}

export interface BrandOption {
  value: string;
  label: string;
  provider?: Provider;
  model?: string;
  disabled?: boolean;
}
/** Seletor nativo com ícone + nome. Teclado, busca por digitação e leitor de tela são do navegador. */
export function BrandSelect({
  options,
  value,
  pick,
  className = '',
  ...props
}: {
  options: BrandOption[];
  value: string;
  pick: (value: string) => void;
} & Omit<ComponentProps<'select'>, 'value' | 'onChange' | 'children'>) {
  const row = (o?: BrandOption) => (
    <>
      {o?.provider && <BrandIcon provider={o.provider} model={o.model} />}
      <span>{o?.label}</span>
    </>
  );
  return (
    <select
      {...props}
      className={`brand-select ${className}`}
      value={value}
      onChange={(e) => pick(e.target.value)}
    >
      <button type="button">{row(options.find((o) => o.value === value) ?? options[0])}</button>
      {options.map((o) => (
        <option key={o.value} value={o.value} disabled={o.disabled}>
          {row(o)}
        </option>
      ))}
    </select>
  );
}
