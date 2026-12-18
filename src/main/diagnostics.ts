import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

type Event =
  | 'app_start'
  | 'backend_ready'
  | 'renderer_ready'
  | 'renderer_gone'
  | 'startup_failed'
  | 'command'
  | 'host_exit'
  | 'host_spawn_failed';
// Accept only enumerated fields: never persist command payloads, prompts, identity or OAuth URLs.
export function diagnostic(
  event: Event,
  data: {
    ok?: boolean;
    exitCode?: number;
    operation?: string;
    reason?: string;
    electron?: string;
    node?: string;
  } = {},
) {
  const directory = process.env.IAMASTER_DIAGNOSTICS_DIR;
  if (!directory) return;
  try {
    mkdirSync(directory, { recursive: true });
    appendFileSync(
      join(directory, 'events.jsonl'),
      JSON.stringify({ at: new Date().toISOString(), event, ...data }) + '\n',
    );
  } catch {
    /* A diagnostic failure must not prevent local chat/history access. */
  }
}
