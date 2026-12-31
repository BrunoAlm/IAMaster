# IAMaster

Veja o [guia da implementação de Projetos, Harness e equipes](docs/harness-implementacao.md) para usar a versão de desenvolvimento e conferir os limites dos testes. O [plano de evolução](docs/plano-harness.md) e a [especificação funcional](docs/harness-especificacao.md) registram o escopo de produto.

Aplicativo Windows para conversar e fazer brainstorm com contas próprias Claude e Codex ou modelos locais no Ollama.

## Recursos da conversa

O chat por texto e voz inclui automaticamente informações do Windows, CPU, placa-mãe, BIOS, GPU, driver, RAM e espaço disponível. Claude e Codex podem pesquisar na web conforme o suporte do modelo e da conta.

Para criar uma pasta, peça diretamente, como em **Crie a pasta C:\Projetos\Ideias**. O IAMaster cria uma pasta por vez em um diretório local existente e informa o resultado na conversa. A ação não exige confirmação.

## Acesso total ao PC

Em qualquer chat, o modelo executa o pedido neste computador, **sem pedir confirmação**: comandos no terminal, leitura e escrita de arquivos, web, instalação e abertura de programas. Claude e Codex usam as ferramentas nativas dos clientes oficiais, com MCP e skills configurados no perfil da conta. Modelos do Ollama que aceitam ferramentas usam as do IAMaster. O uso de cada ferramenta aparece na conversa e **Cancelar** interrompe a execução.

Um erro do modelo ou da transcrição de voz, ou um texto malicioso em uma página, anexo ou documento, pode apagar arquivos sem recuperação ou enviar dados do PC para fora. As saídas das ferramentas são enviadas ao provedor do chat. Controle de mouse e tela ainda não está disponível.

## Troca automática por cota

Na conversa, abra **⋯ → Troca automática**, ajuste a margem de cota restante (1% a 25%), adicione contas com seus modelos na ordem desejada e selecione **Autorizar troca automática**. A conversa pode ter uma seleção própria ou herdar a configuração de agente, projeto ou Harness global. Cada reserva autorizada pode receber o histórico, os pedidos futuros e o contexto do computador. Para impedir o revezamento nesse chat, volte ao mesmo painel e escolha **Desativar troca automática**.

Por padrão, a troca atende conversas digitadas sem anexos. Duas permissões opcionais controlam o que pode ser transferido, inclusive no histórico. Ambas começam desligadas, também para quem já usava o revezamento.

- **Transcrições de voz** permite continuar uma conversa falada em outra conta. O áudio fica local. O microfone é silenciado durante a preparação do resumo e a espera pela reserva. A narração mantém a posição do trecho já processado.
- **Imagens do chat** permite reenviar as imagens aos modelos que aceitam entrada visual. O conector atual do Ollama aceita apenas texto. A geração de uma nova imagem não é repetida automaticamente.

Se faltar uma permissão necessária, a troca automática fica suspensa naquele pedido. Para uma conversa que reúne falas e imagens, habilite ambas somente se desejar compartilhar esses dados com todas as reservas.

Quando a conta informa pouca cota, o IAMaster usa a próxima conta elegível. Se a resposta já começou e ainda há margem, tenta gerar uma nota com o modelo de origem em uma chamada extra de até 20 segundos. Essa chamada usa trechos do pedido e da resposta. O sucessor recebe o pedido original e a resposta parcial mesmo se a nota falhar. A conversa fica no novo modelo até outra troca.

O percentual pode chegar atrasado ou não estar disponível. O aplicativo também reconhece bloqueios de cota informados pelos conectores. Não há modelo em espera. Uma conta usada só volta no mesmo pedido se estiver na lista autorizada e houver nova medição confirmando renovação da janela esgotada. Se não houver destino elegível, uma resposta ainda em curso pode terminar na origem. Em caso de bloqueio, o progresso permanece no histórico. A troca não garante que outro modelo tenha janela de contexto suficiente ou continue exatamente da última palavra.

## Modelos locais

Abra **Modelos locais** na barra lateral e escolha um modelo. A tela estima a compatibilidade com o Windows, a RAM instalada e o espaço em disco. Expanda **Hardware detectado** para consultar o processador e a GPU.

1. Escolha uma assinatura em **Assistente de instalação**. Pergunte sobre desempenho, tire dúvidas ou use **Instale para mim**. Cada mensagem compartilha o resumo do PC e o estado do Ollama com a assinatura e usa sua cota. O histórico fica separado por modelo local, conta e modelo de assinatura.
2. Se necessário, baixe e execute o [instalador oficial do Ollama](https://ollama.com/download/windows). Com o Ollama aberto, clique em **Atualizar**.
3. Confira o nome e o tamanho do modelo e clique em **Confirmar instalação**. O IAMaster solicita o download ao Ollama. Quando terminar, escolha **Usar em nova conversa**.

Em **Explorar modelos**, pesquise por nome ou uso e ordene por populares ou recentes. O catálogo consulta as páginas públicas da biblioteca do Ollama a cada 24 horas ao abrir a tela, com atualização manual e cópia local para uso offline. **Encontrar meu modelo** salva suas preferências neste PC e filtra sugestões por objetivo, tamanho, memória e disco. As estimativas usam o número de parâmetros e podem variar com a quantização. O chat de instalação envia o perfil e sugestões à assinatura junto com sua pergunta.

O filtro **Sem censura** agrupa modelos de texto, imagem e áudio segundo a descrição dos autores. A busca da comunidade consulta o Hugging Face por categoria e mantém uma cópia local por 24 horas. Os resultados de imagem e áudio abrem páginas externas. O instalador integrado atende aos modelos de texto do Ollama.

Para modelos já instalados, basta verificar a conexão e selecionar **Ollama · Local** na conversa. O conector usa a porta local 11434, aceita texto e não requer assinatura para conversar. Modelos de embeddings ou sem suporte a chat podem aparecer na lista e falhar ao responder. Confira a licença de cada modelo antes de usá-lo.

## Conta, modelo e contexto

Na barra de texto, o botão do modelo abre todas as contas juntas: Claude, Codex, Ollama e as demais. Escolha a conta e depois o modelo dela. **Automática** deixa o IAMaster escolher a conta. O botão **Contexto** fica ao lado. Cada conversa nova começa sem modelo: escolha antes do primeiro envio. Depois, o botão mostra sempre o modelo em uso.

## Um Enter para tudo

Escreva `@` na mensagem, ou clique no botão **@**, para escolher quem recebe o pedido. Depois é só apertar Enter. Exemplo: `@Vídeo Higgsfield um farol à noite`.

- **Imagem ComfyUI** gera a imagem neste PC.
- **Imagem Codex** usa a conta Codex da conversa.
- **Vídeo Higgsfield** abre o cartão com o preço. O Enter não gasta créditos.
- **Vídeo Flow** liga o Vídeo pelo Flow na conversa com o Claude e pede o vídeo. Ele para no preço.
- Um modelo do Ollama recebe só aquele texto.

Também vale escrever direto, como `@gerar imagem ComfyUI`. Uma linha acima do texto mostra o que o Enter vai fazer. Sem arroba, a mensagem vai para o modelo da conversa.

## Vídeo pelo Higgsfield

Escreva a cena com `@Vídeo Higgsfield` e aperte Enter, ou peça ao modelo da conversa. O cartão permite escolher Kling, Seedance ou Veo e mostra o preço em créditos. Só o clique em **Gerar por N créditos** envia o pedido, uma vez.

- Exige o programa oficial (`npm install -g @higgsfield/cli`), login no navegador e um plano pago do Higgsfield.
- Se a conta tiver mais de um espaço de trabalho, escolha no cartão qual paga. A escolha vale só no IAMaster e é lembrada nos próximos vídeos.
- Trocar o espaço, o modelo ou uma opção consulta o preço de novo.
- Se a resposta se perder, o IAMaster avisa que não sabe se houve cobrança e oferece a consulta à conta. Ele não reenvia o pedido.
- O vídeo é salvo em `Vídeos\IAMaster\Higgsfield`.

## Vídeo pelo Google Flow

Em uma conversa com o Claude, escreva a cena com `@Vídeo Flow` e aperte Enter. A opção **⋯ → Vídeo pelo Flow** fica ligada na conversa e pode ser desligada ali. O Claude escreve a cena no Flow pelo seu Chrome e para quando o preço aparece. O cartão mostra **Gerar por N créditos**, e só esse clique autoriza a geração, uma vez.

- O Chrome precisa estar aberto, com a extensão do Claude na mesma conta claude.ai usada no IAMaster, e você já dentro do Flow.
- Nas Configurações do agente do Flow, deixe **Confirmar antes de gerar** em **Sempre**. Se não estiver, o Claude é orientado a parar sem enviar nada.
- A parada no preço é uma orientação ao Claude, não um bloqueio. Ele pode errar, então acompanhe no Chrome.
- Se a resposta se perder depois do clique, o IAMaster avisa que não sabe se houve cobrança e não tenta de novo.
- O vídeo é copiado de Downloads para `Vídeos\IAMaster\Flow`. O original fica.

## Imagens locais com o ComfyUI

O IAMaster gera imagens pelo [ComfyUI](https://comfy.org/download) aberto neste PC, sem assinatura e em qualquer conversa.

1. Instale o ComfyUI e coloque um modelo `.safetensors` na pasta `models/checkpoints` dele. Com 4 GB de memória de vídeo, comece por um modelo SD 1.5. SDXL funciona, mas é mais lento.
2. Abra o ComfyUI, depois **Imagem local** na barra lateral, e clique em **Atualizar**. O IAMaster procura nas portas 8188 e 8000. Outra porta pode ser informada em **Avançado**.
3. Escolha o modelo e o formato. Na conversa, escreva `@Imagem ComfyUI` com a descrição, de preferência em inglês, e aperte Enter.

O tipo do modelo (SD 1.5 ou SDXL) define o tamanho da imagem e é detectado pelo arquivo. Se a detecção errar, escolha o tipo em **Avançado**. **Interromper** cancela somente a geração do IAMaster na fila do ComfyUI. Em placas com menos de 8 GB, o IAMaster descarrega os modelos do Ollama antes de gerar. Se havia algum carregado, também libera a memória do ComfyUI ao terminar.

A descrição e a imagem ficam no histórico deste PC e não são enviadas aos modelos de conversa. Para mostrar uma imagem a um modelo com visão, clique em **Usar novamente** e envie a mensagem.

## Etapas na mesma conversa

Escreva um pedido que cite dois ou mais modelos ou contas, como "Claude crie o código, mande o Codex executar e depois você revisa", e use **Dividir em etapas**. Confira conta, modelo, tarefa e papel de cada etapa antes de **Executar etapas**.

A revisão pode devolver problemas para a etapa de execução, até o limite escolhido. Se uma etapa falhar, ficar sem cota ou não confirmar que terminou, o fluxo para e você decide como seguir. A sessão e o modelo da conversa não mudam. Cada etapa gasta a cota da conta escolhida, e os modelos alteram arquivos do PC sem pedir confirmação.

## Modelo local como ajudante

Com o Ollama conectado, um modelo local pode fazer parte do trabalho de duas formas:

- **O modelo principal delega.** Ele pode enviar uma parte simples ao Ollama, conferir o retorno e continuar a mesma resposta. Para impedir isso em uma conversa, abra **⋯ → Ajuda do modelo local**.
- **Você envia direto.** Escreva `@` e escolha o modelo, ou use o seletor **Modelo local** abaixo de cada resposta. Só aquele texto vai ao modelo escolhido. Esse envio não depende do modelo principal, da conta nem da cota dele. Se o principal ainda estiver respondendo, clique em **Interromper** antes.

O modelo local recebe apenas o que foi enviado direto a ele nesta conversa. A resposta entra no histórico, e o modelo principal a recebe na sua próxima mensagem. **Continuar com…** prepara essa mensagem. Os modelos locais aceitam somente texto.

**Etapa 3 em desenvolvimento**, por autorização do usuário mesmo com os testes das etapas 1 e 2 pendentes. Arquitetura: **Tauri 2 + Rust + React/TypeScript + SQLite**, sem Pi. O código inclui imagens, gravação, transcrição/voz local, exportação, **conversa por voz contínua para brainstorm** (envio automático, narração por trechos, interrupção pela fala, apertar para falar) e instalador NSIS. Os testes automatizados das etapas 2 e 3 foram aprovados; a validação manual e com contas reais continua pendente. Consulte o [plano](docs/plano-aplicacao-windows.md), a [base Tauri](docs/etapa-1-tauri.md), os registros das etapas [2](docs/etapa-2-desenvolvimento.md) e [3](docs/etapa-3-desenvolvimento.md) e a [instalação no Windows](docs/instalacao-windows.md).

## Executar em desenvolvimento

Windows x64 com WebView2, Rust estável e ferramentas C++ MSVC/Windows SDK; Node **22.16+** para desenvolvimento. [Pré-requisitos do Tauri](https://v2.tauri.app/start/prerequisites/).

```powershell
npm ci
npm start
```

Para usar dados separados dos dados normais, abra `Iniciar-teste-guiado.cmd` ou execute `npm run guided`. O teste usa `.utmp/guided-tauri/data` e preserva contas/rascunhos entre reinícios. A instalação Rust local desta sessão, em `.utmp`, é reconhecida pelo iniciador.

A primeira compilação pode demorar.

Na aba **Modelos e contas**, conecte uma conta pelo login oficial. No Codex, **Copiar link** permite colar o login no navegador desejado; a abertura no navegador padrão é opcional. Claude utiliza o terminal oficial. Cada conta recebe um perfil novo; os logins padrão dos clientes não são importados.

Crie uma conversa e escolha o provedor/modelo. O catálogo Codex vem de `model/list`; no Claude, cadastre o ID completo disponível na assinatura em **Ajustes**. Acesso e modelo efetivo devem ser confirmados em um turno real. Quotas ausentes são apresentadas como não informadas.

A conta automática considera elegibilidade, sessão e prioridade; uma conta fixa não é substituída silenciosamente. Grupos de quota compartilhada são associações manuais do usuário. Há fila por conta/grupo e confirmação para transferência de histórico. Execuções interrompidas ou incertas não são reenviadas automaticamente.

## Verificar

```powershell
npm run typecheck
npm run check:rust
npm test
npm run probe
npm run smoke
```

`probe` testa dois perfis **vazios** por provedor, sem prompts ou acesso às credenciais padrão; não comprova duas contas autenticadas. `smoke` foi ampliado para mídias e microfone sintético, além de WebView2/React/Tauri e recuperação do SQLite. A nova versão do teste aguarda execução; a aprovação anterior cobria apenas a base da etapa 1. Relatórios e capturas ficam em `.utmp`.

Para gerar o executável de desenvolvimento com assets locais:

```powershell
npm run build:web
npm run build:debug
```

Resultado: `src-tauri/target/debug/iamaster.exe`. `npm run build` gera o executável otimizado sem instalador; `npm run bundle` gera o instalador NSIS (etapa 3, ainda não testado). Os motores de transcrição e voz são baixados em Configurações. Veja [instalação no Windows](docs/instalacao-windows.md).

## Organização

```text
src-tauri/src/core.rs         Núcleo, filas, contas e transição de execuções
src-tauri/src/model.rs        Contratos e validação
src-tauri/src/router.rs       Seleção e reservas por conta/grupo
src-tauri/src/store.rs        SQLite, transações e recuperação
src-tauri/src/providers/      Clientes oficiais e supervisão de processos
src-tauri/capabilities/       Permissões da janela local
src/renderer/                Interface React e ponte Tauri
src/shared/contracts.ts      Contratos da interface
scripts/native.mjs           Comandos com limites de recursos
scripts/smoke.mjs            Verificação real do WebView2/Tauri
src-tauri/src/media.rs        Validação, arquivos, área de transferência e exportação
src-tauri/src/engines.rs      Provisionamento, transcrição e síntese local
src/renderer/MediaTools.tsx   Anexos, microfone, players e configurações de voz
```

Dados normais ficam no diretório local da aplicação `com.iamaster.desktop`; `IAMASTER_DATA_DIR` permite definir outro caminho absoluto. O histórico SQLite usa as permissões locais do Windows e não possui criptografia integral implícita. Credenciais continuam sob gestão dos clientes oficiais em perfis próprios; não entram nos relatórios nem no estado da interface.

Executáveis nativos são encontrados no PATH e nas instalações Windows habituais. É possível informar caminhos absolutos em `IAMASTER_CODEX_BIN` e `IAMASTER_CLAUDE_BIN`. Node não faz parte do núcleo do novo aplicativo.

O protótipo Electron foi preservado em `src/main`, `tests`, scripts históricos e no commit inicial `b45b4dd`. `npm run legacy:test` verifica seus cenários como referência. Dados e credenciais antigos não são migrados automaticamente; o [registro anterior](docs/etapa-1-desenvolvimento.md) mantém suas evidências. Os comandos principais agora executam Tauri.

Imagens, mensagens por microfone e respostas faladas têm implementação inicial na etapa 2, ainda sem compilação/validação dessas mudanças. O provisionamento dos motores é uma ação explícita em Configurações. Conversação contínua pertence à etapa 3 e não foi iniciada. Nenhuma etapa será declarada concluída sem seus testes reais.

## Publicar o aplicativo Windows

O fluxo [Desktop app](.github/workflows/desktop.yml) executa testes e gera o executável, o instalador NSIS e os hashes SHA-256 em pull requests. Para testar manualmente, abra **Actions → Desktop app → Run workflow** com a publicação desmarcada.

Para publicar, atualize a versão em `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` e `src-tauri/tauri.conf.json`. O push na main com alteração de `src-tauri/tauri.conf.json` dispara a publicação. Para repetir uma tentativa, execute o fluxo nessa branch com publicação ativada. O GitHub cria a tag da versão no commit testado e gera as notas da release. Uma tag existente bloqueia a publicação.

A assinatura opcional usa a variável `SIGNPATH_ORGANIZATION_ID` e o segredo `SIGNPATH_API_TOKEN`, com o projeto `IAMaster`, a política `release-signing` e as configurações `exe` e `installer`. Sem a variável, os arquivos são publicados sem Authenticode.

A assinatura do atualizador é independente e obrigatória. A etapa final usa o segredo `TAURI_SIGNING_PRIVATE_KEY` para assinar o instalador e a versão no manifesto `latest.json`. Mantenha uma cópia segura da chave privada fora do repositório. As versões 0.4.0 e 0.5.0 precisam do instalador uma vez. A partir da v0.5.1 o aplicativo instalado no Windows x64 consulta a última release ao abrir, verifica a assinatura e reinicia após instalar uma versão mais nova. A versão atual aparece ao lado de Configurações. Builds de desenvolvimento e sessões com `IAMASTER_DATA_DIR` não se atualizam.
