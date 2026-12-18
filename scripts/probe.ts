import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { CodexConnector } from '../src/main/providers/codex.js';
import { ClaudeConnector } from '../src/main/providers/claude.js';
import { capture, profileEnvironment } from '../src/main/providers/process.js';

// No default profiles, credential files, account identities or prompt contents are read/logged.
const root = resolve('.utmp', `probe-${Date.now()}`);
mkdirSync(root, { recursive: true });
const reports: unknown[] = [];
for (const provider of ['codex', 'claude'] as const) {
  const profiles = [join(root, `${provider}-a`), join(root, `${provider}-b`)];
  const connectors = profiles.map((p) =>
    provider === 'codex' ? new CodexConnector(p) : new ClaudeConnector(p),
  );
  try {
    const version = await capture(provider, profiles[0], ['--version']);
    const before = await Promise.all(connectors.map((c) => c.refresh()));
    // Logging out an empty isolated profile must not alter another empty profile.
    await connectors[0].logout();
    const after = await connectors[1].refresh();
    reports.push({
      provider,
      version: version.stdout.trim(),
      separateProfiles:
        profileEnvironment(provider, profiles[0])[
          provider === 'codex' ? 'CODEX_HOME' : 'CLAUDE_CONFIG_DIR'
        ] !==
        profileEnvironment(provider, profiles[1])[
          provider === 'codex' ? 'CODEX_HOME' : 'CLAUDE_CONFIG_DIR'
        ],
      freshProfilesUnauthenticated: before.every((s) => !s.connected),
      secondProfileUnaffectedByLogout: after.connected === before[1].connected,
      authenticatedTests: 'pending: official login required',
    });
  } catch (error) {
    process.exitCode = 1;
    reports.push({
      provider,
      status: 'blocked',
      error: error instanceof Error ? error.message : 'Falha de protocolo.',
    });
  } finally {
    connectors.forEach((c) => c.close());
  }
}
const report = {
  observedAt: new Date().toISOString(),
  platform: process.platform,
  architecture: process.arch,
  reports,
};
writeFileSync(join(root, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
