# Acesso total nos chats — plano (etapa 1)

Spec: `docs/superpowers/specs/2026-12-29-executor-comandos-design.md`. Execução nesta sessão.

## Restrições
- Sem confirmação e sem chave de ativação.
- Cancelar encerra a árvore de processos do turno; fechar o app não encerra programas abertos pelo chat.
- Pasta de trabalho dos clientes não muda (mudar quebraria a retomada de sessões); o contexto informa a pasta do usuário.

## Tarefas
1. `supervisor.rs`: `SILENT_BREAKAWAY_OK` no job e `kill_tree(&mut Child)`.
2. `providers/mod.rs`: `tool_note(name, detail) -> String` (bloco cercado, que a voz não narra).
3. `claude.rs` e `codex.rs`: ferramentas nativas, sem bloqueio, limite de 1 h por turno.
4. `providers/tools.rs` e `ollama.rs`: `executar_comando`, `ler_arquivo`, `escrever_arquivo`, `abrir_url`; até 20 rodadas; modelo sem suporte segue em texto, com aviso.
5. `desktop.rs`, `relay.rs`, `core.rs`, `README.md`: instruções aos modelos, web ligada e documentação.
6. `npm run check:rust`, `cargo test`, teste real dos comandos.
