# Etapa 1 — migração para Rust/Tauri

Retomada em 18/12/2026 por solicitação explícita do usuário. Estado: **em desenvolvimento; etapa não concluída**.

O usuário autorizou avançar à [etapa 2](etapa-2-desenvolvimento.md) sem validar os logins reais. As evidências abaixo pertencem à base da etapa 1; não certificam as alterações multimodais posteriores. As pendências autenticadas permanecem abertas.

## Implementação atual

- Tauri 2 com WebView2 e reaproveitamento da interface React/TypeScript: abas à esquerda, chat à direita, busca, rascunhos e ações de conversa.
- Núcleo Rust próprio; o aplicativo não inicia Electron, serviço Node ou Pi. Node continua sendo uma ferramenta de desenvolvimento da interface.
- Comando Tauri tipado, validação de entradas no Rust, capability exclusiva da janela local principal e CSP restrita. A interface não recebe acesso genérico ao shell, arquivos ou credenciais.
- SQLite em thread exclusiva, migração inicial versionada, transações e recuperação de execuções interrompidas. Tarefas assíncronas supervisionam os clientes e enviam eventos por filas limitadas.
- Adaptadores Rust para Codex App Server/JSONL e Claude Code/stream-json: autenticação oficial, consulta de estado, modelos Codex, quotas opcionais, sessões, streaming, modelo reportado e cancelamento.
- Perfis próprios por conta e ambiente sem as variáveis herdadas de autenticação dos provedores. Prompts seguem por stdin; executáveis nativos são iniciados sem shell. Job Object do Windows encerra os processos supervisionados ao encerrar o aplicativo.
- Seleção de conta/modelo, prioridade, pausa automática, grupos manuais de quota, reserva por conta/grupo, fila e confirmação específica antes de transferir histórico.
- Login Codex com link efêmero no núcleo, ações explícitas de copiar/abrir e cancelamento. A URL não integra o estado enviado à interface, o SQLite ou os relatórios. Claude utiliza o login oficial interativo em console próprio.

Os conectores foram portados, mas sua implementação não substitui a validação autenticada. Não anunciar suporte completo antes dos testes abaixo.

## Preservação e dados

O protótipo permanece em `src/main`, `tests` e scripts históricos; sua versão completa está no commit inicial `b45b4dd`. `npm run legacy:test` verifica os cenários antigos como referência, sem executar a interface Electron. Electron foi removido das dependências atuais.

O aplicativo novo usa o diretório local associado a `com.iamaster.desktop`, ou o caminho absoluto em `IAMASTER_DATA_DIR`. O teste guiado usa **`.utmp/guided-tauri/data`**, separado de **`.utmp/guided/data`** do protótipo. O banco e os perfis antigos não são importados nem modificados automaticamente.

Antes de oferecer importação do protótipo, implementar backup de banco/mídias, migração versionada e validação das referências. Credenciais não serão importadas automaticamente. Por enquanto, conectar as contas novamente pelo fluxo oficial em perfis novos.

## Executar e verificar

Pré-requisitos: Windows x64, WebView2, ferramentas C++ MSVC/Windows SDK e Rust estável. Node 22.16+ somente para desenvolvimento. A instalação Rust preparada nesta sessão está em `.utmp/cargo` e `.utmp/rustup`; o iniciador a reconhece automaticamente. Em outra máquina, instalar Rust/MSVC conforme [os pré-requisitos do Tauri](https://v2.tauri.app/start/prerequisites/).

```powershell
npm ci
npm start
# Dados isolados, persistentes entre testes:
npm run guided
```

`Iniciar-teste-guiado.cmd` também abre o teste Tauri. O primeiro build pode demorar. Uma restrição anterior limitava as compilações a um núcleo fora da afinidade do BDO. Em 19/12/2026, o usuário removeu a restrição de CPU ligada ao BDO: compilações e motores locais usam a CPU normalmente.

```powershell
npm run typecheck
npm run check:rust
npm test
npm run probe
npm run smoke
npm run legacy:test
```

- `test`: cenários Rust de persistência, recuperação, rollback, fila, paralelismo, quotas, seleção e cancelamento/eventos tardios.
- `probe`: dois perfis vazios por provedor, consulta de autenticação e logout isolado; **não envia prompts nem comprova duas contas autenticadas**. Relatórios sem tokens em `.utmp/rust-probe-*`.
- `smoke`: compila a interface e um executável Windows de desenvolvimento, abre WebView2 oculto em dados novos, testa o botão React, IPC, eventos e recuperação de rascunho após encerramento abrupto. Usa depuração local do WebView2 somente durante o teste e a encerra ao terminar. Captura/relatório em `.utmp/smoke-tauri-*`.
- `build:debug`: gera `src-tauri/target/debug/iamaster.exe` com os assets já gerados por `npm run build:web`. `build` gera a versão otimizada sem instalador; empacotamento pertence à etapa 3.

## Evidências e próximos testes

- Verificação Rust de todos os targets e build React/TypeScript executados com sucesso.
- Dez testes Rust de domínio/persistência aprovados. Os 23 testes históricos do protótipo também passaram.
- Probe Rust aprovado nos dois conectores: perfis A/B inicialmente sem autenticação, logout A confirmado e B permanecendo sem autenticação. Não foi lida nem copiada a conta padrão dos clientes.
- Dependências JavaScript atuais: auditoria sem vulnerabilidades reportadas após remover Electron e atualizar Vite.
- Smoke gráfico Tauri aprovado: WebView2/React, botão de nova conversa, comando Tauri, evento Rust para React, rascunho persistido após encerramento abrupto/reabertura e exclusão. Captura e relatório em `.utmp/smoke-tauri-1797639684809`. Nenhum prompt remoto foi enviado.
- Histórico: a afinidade do `BlackDesert64` (máscara `4095`) bloqueava compilações pela restrição de CPU, removida em 19/12/2026.

Roteiro autenticado, conduzido um passo de cada vez:

1. Abrir `npm run guided` e validar a interface na sessão Windows.
2. Cadastrar Codex A, copiar o link e autenticar no navegador desejado. Repetir cópia/cancelamento antes de autenticar para validar a tentativa.
3. Confirmar identidade, catálogo real e quotas ou ausência explícita. Fixar conta e modelo retornado e enviar uma mensagem fictícia.
4. Validar streaming, segundo turno, cancelamento e reinício/retomada sem reenvio automático.
5. Repetir com Claude A, cadastrando o ID completo do modelo disponível; observar ferramentas ausentes e modelo efetivo.
6. Autenticar outra conta do mesmo provedor, testar chats paralelos, fila do grupo manual e logout isolado sem afetar a primeira conta.
7. Revalidar transferência de histórico, erros de quota/reset, reconexão e restrição efetiva a chat usando somente dados fictícios.

Continuam pendentes: contas reais e renovação concorrente; fixtures reais anonimizadas; deduplicação por identidade/workspace confiável; roteamento por saldos comparáveis; prova de imagem/geração e motores locais de voz com medições no Windows. Não foram escolhidos STT/TTS nem demonstradas latência/eco. Essas pendências impedem concluir a etapa 1; os estudos não são substituídos por controles simulados na interface.

Referências de implementação: [comandos Tauri](https://v2.tauri.app/develop/calling-rust/), [capabilities](https://v2.tauri.app/security/capabilities/), [Codex App Server](https://learn.chatgpt.com/docs/app-server), [CLI Claude](https://code.claude.com/docs/en/cli-reference), [perfis Claude](https://code.claude.com/docs/en/authentication), [supervisão de processos Windows](https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects).
