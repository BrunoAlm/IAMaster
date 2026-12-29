# Todas as ferramentas em qualquer chat

Data: 2026-12-29. Estado: aprovado. Substitui a versão que mantinha as ferramentas nativas bloqueadas.

## Intenção

O que for pedido em um chat deve ser feito no PC, com todas as ferramentas que o modelo consegue usar. O usuário não quer depender de outro aplicativo.

## Objetivos

- Claude e Codex com as ferramentas nativas dos clientes oficiais: terminal, arquivos, busca e leitura na web, subagentes, skills e MCP.
- Sem confirmação por ação.
- Vale para todos os chats, incluindo voz, tarefas de equipes e geração de imagens.
- Ollama executa as mesmas ações básicas por um executor do próprio IAMaster.
- Controle de tela no Windows (etapa 2).

## Abordagens consideradas

1. Executor do app com confirmação. Descartada pelo usuário.
2. Executor do app sem confirmação, com ferramentas nativas bloqueadas. Descartada pelo usuário: deixa ferramentas de fora.
3. **Escolhida:** liberar as ferramentas nativas sem confirmação, e usar executor próprio só onde o provedor não tem ferramentas (Ollama).

## Risco aceito

Um texto malicioso em página, anexo ou documento, ou um erro do modelo ou da transcrição, pode apagar arquivos sem recuperação, ler dados do PC ou enviá-los para fora.

## Etapa 1: ferramentas nativas e executor

**Claude (`providers/claude.rs`).** Trocar `--restricted`, `--safe-mode`, `--tools` e `--permission-mode dontAsk` por `--tools default` e `--permission-mode bypassPermissions`. Carregar skills e servidores MCP do perfil da conta no IAMaster. Remover o aborto em `tool_use` e a checagem de ferramentas no `init`. Rever o limite de 300 s por turno.

**Codex (`providers/codex.rs`).** `sandbox: danger-full-access`, `approvalPolicy: never`, `features.shell_tool` ligado, instruções sem a proibição de comandos, e aceitar os eventos `commandExecution`, `fileChange`, `mcpToolCall` e demais. Conferir na implementação quais recursos (navegador, computer use) o app-server expõe.

**Ollama.** Usar chamada de ferramentas da API com `executar comando`, `ler arquivo`, `escrever arquivo` e `buscar na web`, se houver um meio de busca. Modelos sem suporte a ferramentas continuam só em texto, com aviso.

**Pasta de trabalho.** A pasta do projeto do chat, quando houver; senão, a pasta do usuário.

**Interface.** Cada ferramenta usada aparece na conversa. **Cancelar** encerra o processo e os filhos. Programas abertos ou instalados continuam vivos quando o IAMaster fecha. Hoje os clientes rodam em um job object `KILL_ON_JOB_CLOSE` (`supervisor.rs`), herdado pelos filhos; é preciso ajustar isso para que o software aberto pelo chat não seja encerrado junto.

**Ativação.** Não há chave: o acesso total vale de imediato, em todos os chats (decisão do usuário).

## Etapa 2: controle de tela

O Claude Code no Windows não oferece computer use, e o modo usado pelo IAMaster (`--print`) não o oferece em nenhum sistema. Para ter o recurso, o IAMaster precisa de um servidor MCP próprio ou de terceiros com captura de tela, mouse e teclado. A escolha fica para o desenho da etapa 2.

## Limitações

- Não haverá paridade com o Claude Desktop. Artifacts, conectores da conta claude.ai e outros recursos do aplicativo podem não existir no cliente de linha de comando.
- Os perfis do IAMaster são isolados: skills e MCP precisam ser instalados neles.
- UAC continua aparecendo quando o Windows exigir administrador.

## Verificação

- Testes em Rust dos argumentos de cada provedor e do executor do Ollama.
- Teste real por provedor com dados separados (`npm run guided`): "baixe e instale o ollama pra mim".

## Fica a cargo da implementação

Aparência do registro de ferramentas, e o texto das instruções aos modelos.
