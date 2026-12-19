# Etapa 1 — registro de desenvolvimento

> Registro histórico do protótipo Electron/Node. O usuário autorizou a retomada em Rust/Tauri em 18/12/2026; acompanhe a implementação atual em [etapa-1-tauri.md](etapa-1-tauri.md). Os estados de pausa e resultados abaixo descrevem o protótipo anterior.

Início: 18/12/2026. Estado: **pausada por solicitação do usuário; etapa não concluída**.

Arquitetura aprovada após este protótipo: **Tauri 2 + núcleo Rust + React/TypeScript + SQLite**, sem Pi. O agente responsável confirmou a pausa; não há processos de teste sob seu controle. Código, fixtures e resultados abaixo são do protótipo Electron/Node preservado como referência. A migração não foi iniciada e o desenvolvimento/teste guiado só deve retomar com nova instrução do usuário.

Teste interativo iniciado em 18/12/2026: [roteiro e resultados](teste-guiado-etapa-1.md). O usuário confirmou que a janela abriu sem erros na sua sessão Windows. No login, relatou abertura no navegador errado e ausência de cancelamento/reutilização do link. O fluxo Codex foi corrigido para manter o link disponível por ações explícitas de copiar/abrir; cancelamento oficial e expiração liberam a tentativa. A interface não recebe o URL OAuth. A correção está aguardando reteste do usuário. Os 23 testes automatizados passaram, incluindo sete cenários novos de login.

## Implementado

- Estrutura Electron + React + TypeScript e scripts de build/verificação.
- Janela com abas Conversas e Modelos e contas à esquerda; chat à direita; recolhimento e ajuste de largura da barra.
- Histórico, rascunhos, mensagens parciais, execuções e perfis registrados em SQLite. Reinício marca execuções pendentes como interrompidas, sem reenviar mensagens.
- Busca local em títulos e mensagens; renomear/excluir; copiar resposta; formatação básica segura com blocos de código, sem execução de HTML.
- Ponte IPC restrita, validação de argumentos/remetente, `contextIsolation`, sandbox, bloqueio de navegação, novas janelas e permissões desnecessárias.
- Serviço Node em processo separado, com SQLite nativo do Node. Node será incluído no pacote da etapa 3; por enquanto é uma dependência de desenvolvimento.
- Codex App Server via JSONL: inicialização, login/logout, identidade, modelos, quotas, início/retomada, streaming e interrupção.
- Claude CLI oficial via `stream-json`: identidade/login/logout, sessões, modelo solicitado/reportado, streaming, cancelamento por encerramento do processo e quotas recebidas por evento.
- Ambientes individuais por perfil; remoção de variáveis herdadas de autenticação/API dos provedores. Prompts enviados por stdin, sem interpolação em shell.
- Seleção fixa de modelo e conta; bloqueio se o cliente reportar modelo diferente. Ausência de metadados aparece como não confirmado.
- Roteamento por prioridade, preservação de sessão elegível, reserva atômica de uma execução por conta e por grupo manual. Contas independentes podem executar em paralelo.
- Filas com cancelamento, quotas desconhecidas permitidas, quotas esgotadas bloqueadas até reset conhecido, confirmação para transferência de histórico entre contas, rejeição de resultados tardios após cancelamento.

## Evidência observada

Ambiente: Windows x64; Node 22.16.0; Codex CLI 0.179.0; Claude Code 2.1.353.

1. O esquema TypeScript do App Server instalado foi gerado em `.utmp/codex-schema` para consultar os campos reais da versão.
2. `npm run probe` abriu dois perfis novos por provedor, consultou ambos como não autenticados e confirmou que logout no primeiro não alterou o estado **não autenticado** do segundo. Nenhuma credencial padrão foi importada ou inspecionada.
3. Testes automatizados verificam roteamento fixo, quotas compartilhadas, concorrência/fila, cancelamento/eventos tardios, transferência de histórico, recuperação do banco, rollback e validação de entradas. As fixtures de protocolo são **sintéticas**, baseadas nos contratos documentados; não são eventos reais de uma assinatura.
4. A execução do Electron 37.2.1 revelou ausência do binding `node:sqlite`. O serviço foi separado em um processo Node padrão. O problema do binding é [documentado pelo Electron](https://releases.electronjs.org/pr/47706).
5. O build da aplicação compila. O teste gráfico continua bloqueado neste ambiente: renderer Chromium retorna `launch-failed`, código 49; subprocessos GPU também retornaram `0xC0000135`. Não desabilitamos o sandbox para contornar isso. Portanto, aparência, navegação e interação da janela ainda exigem validação em sessão Windows funcional.

## Decisões e limitações de protocolo

**Claude:** `--bare` não usa login por assinatura, conforme [documentação oficial](https://code.claude.com/docs/en/headless). O adaptador usa `--safe-mode`, `--restricted`, `--tools ""`, configuração MCP vazia/estrita, hooks desligados e ausência de prompts de permissões. Os flags estão presentes no `--help` da versão instalada. A integração bloqueia a execução se o evento de inicialização reportar ferramentas/MCP. Ainda é necessário confirmar, autenticado, que ferramentas embutidas e personalizações gerenciadas não ampliam a superfície.

Não foi demonstrada uma consulta de catálogo por conta na CLI Claude. IDs completos são cadastrados manualmente e identificados como tais; acesso e modelo efetivo exigem teste autenticado. Não há promessa de quota completa consultável fora de um turno. Referências: [CLI](https://code.claude.com/docs/en/cli-reference) e [autenticação com múltiplos perfis](https://code.claude.com/docs/en/authentication).

**Codex:** protocolo implementado a partir do esquema instalado e da [referência oficial do App Server](https://learn.chatgpt.com/docs/app-server). Recursos de shell, aplicativos, plugins, hooks, agentes, browser, computer use, imagem e memória são desabilitados na configuração; o host recusa solicitações de ferramentas/aprovação. A validação autenticada deve provar que a versão não expõe outros caminhos de execução/leitura antes de anunciar atendimento ao critério de restrição a chat. `CODEX_HOME` próprio com credenciais em arquivo evita depender de separação não comprovada do keychain.

**Identidade e quotas compartilhadas:** o email reportado não prova sozinho a identidade do workspace/bucket. Não foi implementada deduplicação automática de assinaturas nem detecção automática de grupos. O usuário pode associar manualmente contas ao mesmo grupo, sinalizado na interface. Percentuais não são somados; prioridade desempata novas conversas. Comparação de saldo entre dados comparáveis ainda não participa do desempate.

**Atualização de dependências:** Electron 37.2.1 e Vite 5.4.19 foram usados porque estavam disponíveis no cache local, com acesso ao registro externo bloqueado. Não são a escolha final para distribuição. Atualizar versões suportadas, revisar dependências e repetir verificação de compatibilidade antes de empacotar.

## Para concluir a etapa 1

- Autenticar pelo menos duas contas do mesmo provedor em perfis do IAMaster; demonstrar login/logout/renovação concorrente sem colisão de credenciais.
- Conversar de verdade com ambos os conectores: primeiro envio, streaming, segundo envio na mesma sessão, reinício/retomada e modelo reportado.
- Demonstrar chats paralelos em contas independentes e fila de grupo compartilhado com contas autenticadas.
- Recolher eventos reais anonimizados para testes dos parsers, inclusive erro, limite, reset e cancelamento.
- Validar a restrição efetiva a chat sem acesso arbitrário ao disco/comandos, inclusive plugins/hooks gerenciados e atualizações dos clientes.
- Validar UI em Windows: criação, login, seleção, rascunho entre abas/chats, redimensionamento, cancelamento, busca, renomeação, exclusão e recuperação.
- Resolver deduplicação confiável de conta/workspace e confirmar quais quotas são de fato compartilhadas.
- Revisar dependências e manter um teste de compatibilidade dos clientes oficiais.

## Viabilidade das etapas seguintes

| Caminho                    | Evidência atual                                 | Falta demonstrar no Windows alvo                                               |
| -------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------ |
| Imagem para Codex          | Tipos de entrada no protocolo instalado         | Envio autenticado e limites reais                                              |
| Imagem para Claude         | Entrada estruturada documentada                 | Transporte na CLI oficial com ferramentas desativadas                          |
| Geração Codex              | Capacidade documentada para planos elegíveis    | Habilitação restrita da ferramenta; eventos e recuperação do arquivo           |
| STT pt-BR                  | Candidato `whisper.cpp` definido no plano       | Runtime/pesos, integridade, qualidade e latência em CPU                        |
| TTS pt-BR                  | Candidatos Kokoro e Piper definidos no plano    | Dependências, licença do pacote escolhido, qualidade, primeiro áudio e memória |
| Fim de fala/VAD            | Fluxo previsto no plano                         | Captura, limiar de silêncio e pausas naturais                                  |
| Narração durante streaming | Adaptadores têm caminho de deltas textuais      | Segmentação estável e latência real nos dois provedores                        |
| Interrupção e eco          | Cancelamento lógico coberto por teste sintético | Microfone, reprodução, barge-in, fones/alto-falantes e eventos tardios reais   |

Nenhum motor de voz foi escolhido definitivamente: não há medições locais que sustentem essa decisão. Não há impedimento técnico comprovado para esses caminhos, mas a viabilidade ponta a ponta permanece não demonstrada e impede considerar a etapa encerrada.
