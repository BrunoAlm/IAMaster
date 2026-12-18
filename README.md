# IAMaster

Aplicativo Windows para conversar e fazer brainstorm com contas próprias Claude e Codex.

**Desenvolvimento pausado por solicitação do usuário.** A arquitetura aprovada é **Tauri 2 + núcleo Rust + React/TypeScript + SQLite**, sem Pi. A etapa 1 só será retomada com nova instrução do usuário. O agente responsável confirmou a pausa e a ausência de processos de teste sob seu controle.

O código atual é o protótipo Electron/Node da etapa 1, preservado como referência. A migração para Rust/Tauri ainda não começou. Consulte o [plano em três etapas](docs/plano-aplicacao-windows.md#8-entrega-em-3-etapas) e o [registro de desenvolvimento](docs/etapa-1-desenvolvimento.md).

As instruções abaixo se aplicam ao protótipo preservado; não representam a futura execução Tauri e ficam pausadas junto com a etapa 1.

## Executar em desenvolvimento

Windows x64, Node **22.16+** e os clientes oficiais Codex/Claude Code instalados.

```powershell
npm ci
npm start
```

Na aba **Modelos e contas**, conecte uma conta usando o login oficial. Para Codex, clique em **Copiar link** e cole na barra de endereços do navegador desejado. **Abrir no navegador padrão** é uma ação opcional; o app não abre um navegador automaticamente. Enquanto o login estiver ativo, o link pode ser copiado novamente e **Cancelar login** encerra a tentativa e libera um novo login na mesma conta. Claude abre um terminal oficial para concluir o fluxo interativo, com cancelamento disponível no cartão da conta. Clique em **Atualizar conexão** depois de autenticar. Cada conta usa um perfil novo: logins existentes nos clientes não são importados.

Crie uma conversa, selecione o provedor e fixe o modelo. O catálogo Codex vem de `model/list`. Para Claude, abra **Ajustes** na conta e informe o ID completo disponível na sua assinatura: esta versão não presume um catálogo por conta que a CLI não fornece. O acesso ao modelo Claude permanece não verificado até o primeiro envio.

Conta automática escolhe uma conta conectada que tenha o modelo selecionado; conta fixa restringe o envio àquela conta. Ajustes permitem prioridade, pausa da seleção automática e associação **manual** a um grupo de quota compartilhada. Mensagens esperando uma conta ocupada ficam na fila. Uma execução com resultado incerto nunca é reenviada automaticamente.

## Verificar

Para o teste interativo da etapa 1, abra `Iniciar-teste-guiado.cmd` ou execute `npm run guided`. O [roteiro guiado](docs/teste-guiado-etapa-1.md) registra a sequência e os critérios de aceite. O teste mantém contas e histórico em `.utmp/guided/data`, separados da execução normal.

```powershell
npm run typecheck
npm test
npm run probe
npm run smoke
```

- `test`: testes de roteamento, concorrência, transferência de histórico, cancelamento, SQLite, protocolo e comunicação com o serviço local.
- `probe`: inicia os clientes reais em dois perfis **vazios** por provedor, consulta autenticação e testa logout de um perfil. Não lê o login padrão, não envia prompts, não comprova isolamento de duas contas autenticadas. Grava relatório em `.utmp/probe-*/report.json`.
- `smoke`: tenta carregar a janela real com sandbox, verifica preload/IPC e captura a tela em `.utmp`. Exige sessão gráfica que permita iniciar o renderer Chromium. Falha explicitamente se a janela não iniciar.

## Organização

```text
src/renderer/          React: barra lateral, contas, chat e rascunhos
src/shared/            Contratos de operações e estado
src/main/index.ts      Janela Electron e validação de remetente IPC
src/main/preload.cts   Ponte restrita entre interface e processo principal
src/main/backend.ts   Supervisor do serviço Node
src/main/host.ts       Serviço local e fluxo de login
src/main/service.ts    Conversas, envios, cancelamento e eventos
src/main/router.ts     Reservas por conta/grupo e elegibilidade
src/main/store.ts      SQLite e recuperação de execuções interrompidas
src/main/providers/    Protocolos oficiais Codex e Claude Code
```

O serviço Node separado mantém SQLite e processos dos provedores fora da interface e evita depender do ABI/módulo SQLite do Electron. Em desenvolvimento usa Node do PATH. O instalador futuro deverá incluir `resources/runtime/node.exe`; o usuário final não deverá precisar de ferramentas de desenvolvimento.

Dados ficam no `userData` do Electron (`iamaster.db` e `profiles/<uuid>`). Para desenvolvimento isolado, configure `IAMASTER_DATA_DIR`. Credenciais pertencem aos clientes oficiais e não entram no banco nem em diagnósticos. O perfil Codex usa armazenamento em arquivo dentro de seu `CODEX_HOME` exclusivo para evitar colisões no armazenamento padrão. Isso não constitui criptografia em disco.

Executáveis nativos são localizados no PATH e nas instalações Windows habituais. Instalações diferentes podem usar `IAMASTER_CODEX_BIN`, `IAMASTER_CLAUDE_BIN` e `IAMASTER_NODE_BIN`, com caminhos absolutos. Não são executados wrappers `.cmd`/PowerShell para enviar prompts; mensagens seguem por stdin com `shell:false`.

## Estado e limites desta implementação

Consulte [o registro da etapa 1](docs/etapa-1-desenvolvimento.md) para evidências, impedimentos e testes manuais restantes. Esta versão é de desenvolvimento e ainda não anuncia suporte completo às duas assinaturas.

As versões de Electron/Vite usadas neste ambiente vieram do cache disponível, pois downloads externos foram bloqueados. **Atualizar essas dependências para versões suportadas e repetir os testes é requisito antes de distribuir o aplicativo.** O lockfile usa o registro público normal; o espelho temporário de cache usado no desenvolvimento não é necessário para executar o projeto com acesso à rede.

Imagens, transcrição, síntese e conversa contínua pertencem às etapas seguintes; seus estudos de viabilidade e medições ainda estão pendentes. Nenhum desses controles aparece como recurso disponível nesta versão.
