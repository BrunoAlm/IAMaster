# IAMaster — plano da aplicação Windows

Data: 18/12/2026. Estado: **etapa 1 retomada por instrução explícita do usuário; em desenvolvimento**. Arquitetura aprovada: **Tauri 2 + núcleo Rust + React/TypeScript + SQLite**, sem Pi. A migração foi iniciada; o protótipo Electron permanece como referência. Evidências atuais e pendências em [migração Tauri](etapa-1-tauri.md); evidências históricas em [registro do protótipo](etapa-1-desenvolvimento.md).

## 1. Objetivo e premissas

Aplicativo desktop para conversar e fazer brainstorm com Claude e Codex usando contas conectadas simultaneamente, acompanhar suas quotas, enviar mensagens por áudio pelo microfone, ouvir respostas faladas, conversar por voz em modo contínuo, enviar imagens, visualizar imagens geradas e escolher explicitamente o modelo e, quando necessário, a conta.

Diretrizes confirmadas pelo usuário e premissas de implementação:

- Uso pessoal/local, confirmado pelo usuário, com contas próprias ou cujo uso esteja autorizado.
- Distribuição do uso entre contas elegíveis, confirmada pelo usuário, preservando a quota real de cada assinatura. Se várias contas já consumirem a mesma quota no provedor, elas formam um grupo de quota compartilhada.
- Um chat envia cada mensagem para uma conta e um modelo. Chats diferentes podem gerar respostas em paralelo.
- A aplicação não reúne quotas no servidor dos provedores. Também não pressupõe que toda conta tenha acesso a todos os modelos.
- O MVP é um chat com texto, gravação/envio de mensagens de voz por botão de microfone, respostas faladas com síntese local, modo de conversação contínua para brainstorm, envio de imagens e geração/visualização de imagens nos conectores compatíveis, conforme solicitado pelo usuário. Execução de comandos, edição geral de arquivos e ferramentas de agentes ficam desabilitadas; a ferramenta oficial de geração de imagens é a exceção necessária.

## 2. Viabilidade e integrações

### Codex

Integrar pelo `codex app-server`, via stdio/JSON-RPC. A superfície documentada oferece autenticação, threads, streaming, `model/list`, `account/rateLimits/read` e notificações de atualização de limites. Usar os modelos retornados pela conta, sem fixar versões no produto. A documentação distingue aplicações locais/open source de serviços comerciais/hospedados; distribuição comercial exige avaliar Sign in with ChatGPT. [Documentação do App Server](https://learn.chatgpt.com/docs/app-server).

Cada conta terá um processo e um `CODEX_HOME` próprios. Preferir o armazenamento de credenciais do sistema oferecido pelo cliente, verificando na prova de conceito que perfis distintos não colidem. O login e a renovação ficam sob responsabilidade do Codex. [Autenticação e armazenamento](https://learn.chatgpt.com/docs/auth).

O App Server aceita imagens como entrada. A documentação de planos confirma geração integrada no Codex em planos elegíveis, consumindo os limites da assinatura. Validar na prova de conceito da etapa 1 como a versão instalada expõe a ferramenta e retorna os arquivos/eventos de resultado ao App Server; a disponibilidade no produto não garante a mesma superfície em toda integração. [Imagens e limites no Codex](https://learn.chatgpt.com/docs/pricing?codex-pricing-plans=individual#how-does-image-generation-count-toward-usage-limits).

### Claude

Executar o binário oficial e não modificado do Claude Code. O usuário conclui o login no fluxo da Anthropic; a aplicação não coleta nem copia tokens da assinatura. As condições atuais distinguem hospedar o binário oficial de oferecer login Claude.ai dentro de um produto próprio. A adequação da integração proposta precisa ser validada antes de prometer suporte distribuído. [Condições de integração e autenticação](https://code.claude.com/docs/en/legal-and-compliance).

A documentação descreve múltiplas contas com `CLAUDE_CONFIG_DIR` separado por perfil. Isso orienta o isolamento, que ainda deve ser verificado no Windows com login, logout e renovação concorrentes. [Autenticação de múltiplas contas](https://code.claude.com/docs/en/authentication).

O modo programático documenta respostas em `stream-json` e retomada por ID de sessão. Validar seu funcionamento no cenário pessoal com assinatura e as condições aplicáveis ao uso pretendido. [Execução programática](https://code.claude.com/docs/en/headless).

A entrada estruturada documenta mensagens com imagens; validar o transporte correspondente na CLI oficial sem depender de acesso irrestrito ao disco. Claude aceita imagens para análise, mas não gera fotos ou ilustrações nativamente. O MVP oferece leitura de imagens pelo Claude e geração pelo conector Codex compatível. [Entrada de imagens](https://code.claude.com/docs/en/agent-sdk/streaming-vs-single-mode), [capacidades visuais do Claude](https://support.claude.com/en/articles/9002504-can-claude-produce-images).

Para quotas, consumir eventos estruturados expostos pelo cliente oficial. A referência descreve `rate_limit_event`, com utilização e reset opcionais; isso não garante um painel completo de quotas consultável a qualquer momento. Dados ausentes aparecem como “Não informado”. [Referência de eventos](https://code.claude.com/docs/en/agent-sdk/typescript#sdkratelimitevent).

**Condição para avançar:** validar os dois conectores antes de construir a interface completa. Se um conector de assinatura não atender ao cenário, registrar a limitação. API paga é uma alternativa separada, com cobrança própria, e nunca uma troca automática de assinatura.

### Entrada por áudio

No modo de mensagem gravada, gravar no aplicativo, transcrever localmente e enviar o texto revisado ao modelo selecionado. No modo de conversação contínua, a ativação explícita permite detectar o fim da fala e enviar a transcrição final automaticamente. O chat preserva o áudio original com player e a transcrição efetivamente enviada. Assim, a voz funciona com ambos os conectores sem pressupor suporte a bytes de áudio nas sessões de chat.

Coordenar captura e buffers no núcleo Rust, com indicadores e controles na interface Tauri. A prova de conceito escolherá captura nativa no Windows ou captura no WebView via `getUserMedia`/`MediaRecorder`, conforme latência, permissão e cancelamento de eco comprovados. Não enviar amostras de áudio continuamente como JSON pela ponte da interface; usar buffers/canais apropriados e enviar apenas estado e nível de entrada à UI. Avaliar `whisper.cpp` com um modelo multilíngue para transcrição local em português do Brasil, como executável auxiliar ou integração nativa supervisionada pelo Rust. Selecionar o modelo conforme qualidade e desempenho medidos no Windows alvo; executar fora do processo da interface. Preparar o áudio no formato aceito pelo motor. Disponibilizar o componente e seus pesos no pacote ou em download inicial com progresso, espaço necessário e verificação de integridade. Não exigir Python, ferramentas de desenvolvimento ou chave de API do usuário. [Captura de microfone](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia), [gravação](https://developer.mozilla.org/en-US/docs/Web/API/MediaRecorder), [motor local](https://github.com/ggml-org/whisper.cpp).

Claude Code documenta ditado nos clientes oficiais, mas isso não garante um serviço de transcrição reutilizável pelo aplicativo. Não depender de endpoints internos nem pressupor que a assinatura oferece uma API de voz. Transcrição em nuvem será uma opção futura explícita, com sua autenticação e cobrança identificadas. [Ditado no Claude Code](https://code.claude.com/docs/en/voice-dictation).

### Saída por áudio: assinatura ou modelo local

ChatGPT e Claude oferecem conversas faladas em seus aplicativos oficiais. As fontes consultadas não estabelecem uma interface de síntese de voz reutilizável por esta aplicação com a quota de login do Codex/Claude Code. Não confundir acesso ao recurso no aplicativo oficial com acesso programático para narrar respostas arbitrárias. [Voz no ChatGPT](https://help.openai.com/en/articles/20001274-chatgpt-voice), [voz no Claude](https://support.claude.com/en/articles/11101966-use-voice-mode).

A OpenAI oferece geração de áudio por API, com faturamento separado. Há um benefício de créditos de API para assinaturas Pro e Business elegíveis, que pode cobrir Realtime após ativação e vínculo de organização. Esse saldo tem limites próprios e não amplia a quota do Codex. Não presumir elegibilidade nem ativar uso pago automaticamente. [Faturamento separado](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform), [benefício de créditos](https://help.openai.com/en/articles/20001626-api-credits-benefit-for-eligible-chatgpt-subscriptions).

Decisão do MVP: síntese de fala local independente do provedor do chat. Avaliar **Kokoro-82M** com vozes pt-BR; comparar **Piper** como alternativa de motor local. Escolher uma implementação após medir qualidade, tempo até o primeiro áudio, memória e funcionamento em CPU no Windows alvo. A disponibilidade de voz pt-BR no modelo não garante suporte no runtime/pacote escolhido; validar o conjunto completo e suas dependências antes de adotá-lo. [Vozes pt-BR do Kokoro](https://huggingface.co/hexgrad/Kokoro-82M/blob/main/VOICES.md#brazilian-portuguese), [Piper](https://github.com/OHF-Voice/piper1-gpl).

Provisionar motor, modelo e recursos de pronúncia com o instalador ou download inicial verificável. A leitura funciona offline após esse provisionamento, sem chave de API ou consumo adicional das assinaturas. Manter o motor atrás de uma interface substituível para permitir TTS em nuvem no futuro, com adesão explícita e custo identificado.

## 3. Interface: uma janela principal

Layout de duas áreas, conforme solicitado pelo usuário: barra lateral à esquerda, organizada em abas, e chat ocupando todo o espaço restante à direita. A barra lateral pode ser redimensionada e recolhida. Conectar contas abre um diálogo; configurações ficam no rodapé da barra lateral.

- **Aba Conversas:** botão “Novo chat”, busca e histórico agrupado por data, com indicador de geração em andamento.
- **Aba Modelos e contas:** catálogo de modelos, seleção/fixação de modelo e conta para a conversa ativa, contas conectadas, limites individuais e ações de conexão. Contas e quotas ficam nesta mesma aba.
- Alternar abas preserva a conversa aberta, rascunho, anexos e geração em andamento. A seleção de modelo pertence à conversa, independentemente da aba visível.
- O cabeçalho do chat mostra apenas o título e um resumo compacto do modelo/conta em uso. Clicar no resumo abre a aba “Modelos e contas”.
- O modo de brainstorm por voz é ativado no próprio chat, com controles persistentes de silenciar microfone, pausar escuta e encerrar a sessão, sem ocupar uma terceira coluna.

```text
┌─────────────────────────┬───────────────────────────────────────────────┐
│ IAMaster                │ Título do chat                                │
│ [Conversas] [Modelos e   │ Modelo fixado · Conta automática              │
│              contas]    ├───────────────────────────────────────────────┤
│                         │                                               │
│ [+ Novo chat]           │ Você: texto, imagens ou áudio com transcrição │
│ [Buscar conversas...]   │                                               │
│                         │ IA: resposta em streaming          [Ouvir]   │
│ Hoje                    │                                               │
│ • Conversa A            │ [Imagem gerada — clique para ampliar]         │
│ • Conversa B ●          │                                               │
│                         │                                               │
│ Ontem                   │                                               │
│ • Conversa C            │ [Conversar por voz] [Estado da sessão]         │
│                         ├───────────────────────────────────────────────┤
│                         │ [Miniaturas] [Digite sua mensagem...]         │
│ Configurações           │ [Anexar] [Mic] [Gerar imagem]         [Enviar] │
└─────────────────────────┴───────────────────────────────────────────────┘
```

O exemplo mostra a aba “Conversas” aberta. Ao selecionar “Modelos e contas”, somente o conteúdo da barra lateral é substituído pelo catálogo, controles de fixação e lista de contas/quotas; o chat permanece à direita com a mesma largura. Os valores acima são apenas ilustrativos.

### Contas e limites

- Apelido, provedor, identificação confirmada quando disponível, plano, estado de conexão e modelos acessíveis.
- Quotas separadas por janela e por grupo: percentual usado, próxima renovação e horário da última leitura.
- Estados distintos: conectada, gerando, reconectar, quota esgotada, indisponível e quota desconhecida.
- Ações: conectar, reconectar, pausar para seleção automática, definir prioridade e desconectar.
- Quando várias contas consomem o mesmo grupo, mostrar a relação e a quota uma única vez na visão agregada.
- Não somar percentuais de planos diferentes. O resumo pode dizer “2 contas elegíveis para este modelo”.
- Não converter percentual de quota em “mensagens restantes” sem dado oficial que permita essa conversão.

### Chat e histórico

- Texto, Markdown seguro, blocos de código, copiar resposta, interromper e tentar novamente.
- Botão de microfone junto ao campo de mensagem para gravar, parar a gravação, ouvir, descartar e enviar uma mensagem de voz com transcrição revisável.
- Botão “Ouvir” em cada resposta textual e opção “Ler respostas automaticamente” por conversa, com controles de pausa, continuar e parar.
- Ação “Conversar por voz” para brainstorm contínuo, com envio automático ao terminar de falar, resposta narrada por trechos e interrupção pela fala do usuário.
- Envio de imagens por seletor de arquivo, arrastar e soltar e colar da área de transferência, com miniaturas removíveis antes do envio.
- Imagens enviadas e geradas aparecem na própria conversa, com ampliação, zoom, copiar e salvar como.
- Histórico local com busca, renomear, excluir e exportar conversa em Markdown/JSON com pasta de imagens e áudios associada.
- Cada resposta informa o provedor, a conta e o modelo reportado; quando não confirmado, indicar essa condição.
- Ao navegar para outro chat, a geração em andamento continua e aparece um indicador na lista.
- Ao reabrir o aplicativo, restaurar conversas e rascunhos; uma geração interrompida pelo fechamento não é reenviada automaticamente.
- O histórico do MVP contém as conversas criadas no IAMaster. Importar chats de outros aplicativos fica para depois.

### Microfone e mensagens gravadas: requisito obrigatório do MVP

- Um clique em “Mic” solicita acesso ao microfone quando necessário e inicia a gravação; outro clique encerra. O estado ativo mostra ícone destacado, nível de entrada e duração. A ação “Parar gravação” é distinta de “Interromper resposta”.
- Usar o dispositivo padrão do Windows e oferecer seleção de outro microfone nas configurações. Tratar permissão negada, dispositivo ausente/desconectado ou ocupado e ausência de fala com mensagem clara e opção de tentar novamente.
- Neste modo, o fluxo é gravar → parar → transcrever localmente → ouvir/revisar → enviar. Parar não envia automaticamente. Oferecer descarte em qualquer etapa e permitir editar o texto reconhecido antes do envio. O envio automático pertence exclusivamente ao modo “Conversar por voz”, descrito adiante.
- Estados visíveis: solicitando acesso, gravando, transcrevendo, pronto para envio e falha. O usuário pode combinar a transcrição com texto digitado e imagens no mesmo envio.
- Limite inicial de cinco minutos por gravação, exibido antes de começar; ao atingir o limite, encerrar e apresentar a prévia sem enviar. Validar consumo de memória e tamanho máximo no Windows alvo.
- Vincular a gravação ao chat em que começou. Ao trocar de chat, interromper a captura e preservar o áudio no rascunho de origem. Alternar abas da barra lateral mantém o indicador de gravação visível no chat.
- Liberar o microfone ao parar, cancelar, fechar o chat ou sair do aplicativo; nunca reativá-lo automaticamente após reinício. A recuperação de rascunhos cobre gravações já finalizadas, sem prometer recuperar uma captura perdida por falha abrupta.
- Na conversa enviada, mostrar player com duração e a transcrição usada pelo modelo, identificando que o provedor recebeu texto. Não apresentar análise de voz, entonação ou sons quando somente a transcrição tiver sido enviada.
- Falha de transcrição mantém o áudio para ouvir, tentar novamente ou descartar, sem enviar texto incompleto. O rascunho preserva o vínculo entre áudio e transcrição, inclusive após reiniciar.
- Transcrição local não consome quota das assinaturas; o envio do texto segue o roteamento e os limites normais da conta escolhida. A fala reconhecida é conteúdo de mensagem e não pode acionar comandos da interface ou enviar por conta própria.
- Validar português do Brasil, nomes de modelos e termos técnicos na prova de conceito. Mensagens gravadas e conversação contínua são dois modos disponíveis no MVP.

### Respostas faladas: requisito obrigatório do MVP

- Cada resposta textual concluída oferece “Ouvir”. Nas configurações, permitir selecionar voz pt-BR, velocidade e volume; testar a voz com uma frase curta.
- Oferecer leitura automática das novas respostas na conversa ativa, habilitada pelo usuário. No chat convencional, pode narrar depois da conclusão; no modo de conversação contínua, iniciar por frases/trechos estáveis durante o streaming, conforme descrito adiante.
- Sintetizar o texto da própria resposta, sem uma chamada adicional a outro modelo para reescrever ou resumir. Converter Markdown em texto legível; omitir blocos extensos de código e endereços de links da narração, com indicação no player de que esses trechos estão disponíveis no texto. Não inventar descrições de imagens.
- Identificar a leitura como voz sintética local do IAMaster, separada do modelo que produziu a resposta. Isso permite narrar tanto Claude quanto Codex com a mesma voz, preservando o texto original.
- Exibir estados de preparação, síntese, reprodução, pausa e falha. Disponibilizar parar, repetir e salvar o áudio. Falha na voz não impede leitura do texto nem provoca reenvio do prompt ao provedor.
- Executar síntese em processo separado, com fila e limites de uso de CPU/memória compartilhados com a transcrição. Dividir textos longos em trechos estáveis, preservando ordem e permitindo cancelamento sem bloquear a janela.
- Manter somente uma reprodução ativa. Ao iniciar uma mensagem gravada, parar a fala para evitar recapturar a própria resposta; no modo contínuo, aplicar detecção da fala do usuário e controle de eco. Ao trocar de chat ou sair, interromper reprodução e leitura automática pendente. Recolher a barra lateral ou alternar suas abas mantém os controles de reprodução acessíveis no chat.
- Vincular os arquivos de voz ao texto, motor, voz, velocidade e versão utilizados. Reutilizar áudio já sintetizado quando esses parâmetros forem iguais; permitir reproduzir após reinício e exportar junto ao histórico.
- Preservar claramente o que já foi reproduzido se a síntese for cancelada. No chat convencional, parar a voz não cancela a geração textual; no modo contínuo, a interrupção por fala solicita também o cancelamento do turno anterior. Os controles precisam indicar a ação correta.
- Não adicionar escuta permanente fora de uma sessão explicitamente ativada nem clonagem de voz. O usuário pode escolher mensagens gravadas com revisão ou conversação contínua com envio automático.

### Conversação contínua para brainstorm: requisito obrigatório do MVP

Objetivo: permitir explorar ideias falando naturalmente, sem clicar em Enviar a cada intervenção. É uma experiência de baixa latência construída sobre transcrição local, chat em streaming e síntese local; não pressupõe uma API de áudio em tempo real incluída na assinatura.

**Fluxo:** ativar “Conversar por voz” → ouvir o usuário → detectar fim da fala → finalizar transcrição → enviar ao modelo → narrar os primeiros trechos estáveis da resposta enquanto o restante é gerado → voltar a ouvir. A sessão mantém o mesmo chat e suas políticas de modelo/conta.

- Ao ativar, indicar claramente que falas finalizadas serão enviadas automaticamente. Exibir microfone ativo, nível de entrada e estados “Ouvindo”, “Transcrevendo”, “Aguardando resposta”, “Respondendo”, “Pausado” e “Falha”. Disponibilizar silenciar, pausar, retomar e encerrar por botão/teclado.
- Detectar início e fim de fala localmente, avaliando Silero VAD em ONNX. Usar silêncio configurável, com ponto de partida de aproximadamente um segundo, a calibrar para pausas de raciocínio no brainstorm. VAD detecta fala/silêncio; não substitui transcrição, identificação de locutor ou cancelamento de eco. [Detector local de atividade de voz](https://github.com/snakers4/silero-vad).
- Manter um pequeno buffer anterior ao início detectado para não cortar a primeira sílaba. Transcrição parcial pode aparecer como prévia, mas somente uma transcrição final por intervenção é enviada. Descartar silêncio e ruído sem fala reconhecida; erros de transcrição interrompem o envio automático e preservam o rascunho para revisão.
- O limite de cinco minutos vale por intervenção, não pela sessão inteira. Ao atingir o limite, preservar a gravação e pausar para revisão, evitando fragmentar e enviar uma ideia longa automaticamente. Permitir encerrar a fala por botão quando a detecção demorar.
- A voz de resposta usa frases/trechos completos de texto voltado ao usuário. Não narrar raciocínio interno, progresso de ferramentas ou deltas ainda sujeitos a revisão. O adaptador precisa identificar os eventos adequados; validar isso nos dois conectores na prova de conceito. Se o provedor só expuser texto estável no final, registrar o atraso e manter a compatibilidade visível, sem afirmar a mesma latência.
- Associar trechos a uma execução e manter fila ordenada de síntese/reprodução. Novos trechos não reiniciam a leitura anterior. Se o texto gerado for revisado, corrigir os trechos ainda não reproduzidos e preservar o registro do que foi efetivamente narrado.
- Quando o usuário voltar a falar durante a resposta, parar o áudio imediatamente, descartar a fila de voz pendente e solicitar interrupção do turno ao conector. Capturar a nova fala desde o início; aguardar a confirmação/estado terminal do turno anterior antes de enviar a próxima intervenção na mesma sessão. Se a interrupção remota falhar, mostrar o estado e manter a próxima mensagem pendente.
- Ignorar eventos tardios da execução interrompida para que não voltem a tocar nem sejam anexados à resposta seguinte. Preservar no histórico texto gerado e marcas de resposta interrompida/trechos narrados; não tratar o restante não ouvido como uma resposta já apresentada oralmente.
- Avaliar cancelamento de eco na captura e usar a referência do áudio reproduzido para evitar que o aplicativo responda à própria voz. Testar com fones e alto-falantes. Caso o dispositivo não permita separar as falas com confiabilidade, indicar a limitação e oferecer fones ou modo de apertar para falar; não considerar detecção simples de volume como solução suficiente.
- Usar uma única sessão contínua ativa e uma única geração por conversa. Se o usuário falar durante a espera pelo modelo, aplicar a mesma regra de interrupção. Não empilhar várias requisições a cada pausa nem alternar contas para acelerar turnos sobrepostos.
- Respeitar modelo fixado, elegibilidade e quotas. Falta de conta, pedido de reconexão, falha de rede ou necessidade de confirmar troca de provedor/perfil pausa o envio automático. A retomada exige ação do usuário; não acumular nem reenviar falas automaticamente quando a quota renovar.
- Pausar/encerrar libera o microfone e cancela filas locais; encerrar solicita também a interrupção do turno ativo. Trocar de chat, fechar, suspender ou bloquear o Windows encerra a escuta. Retomar o aplicativo não reativa microfone nem envio automático.
- Preservar intervenções de áudio, transcrições e respostas no histórico normal. Não armazenar continuamente o silêncio ou sons ambientes fora das intervenções; marcar claramente o estado de escuta e o que chegou a ser enviado.
- Oferecer um estilo opcional “Brainstorm”: respostas curtas, ideias em pequenos grupos e uma pergunta por vez, deixando o usuário conduzir os desvios. É uma orientação do chat, sem um modelo adicional. O usuário pode pedir detalhamento; não gerar resumos ou atas com chamadas extras sem solicitação.
- Medir separadamente tempo para detectar o fim da fala, transcrever, obter primeiro trecho utilizável e tocar o primeiro áudio, além do tempo para parar ao ser interrompido. Definir metas e hardware de referência na prova de conceito e registrar mediana e percentil 95; não prometer resposta instantânea nem equivalência a serviços nativos de voz.

```mermaid
flowchart LR
  LISTEN[Escuta ativa] --> END[Detectar fim da fala]
  END --> TEXT[Transcrição final]
  TEXT --> CHAT[Chat em streaming]
  CHAT --> CHUNKS[Frases estáveis]
  CHUNKS --> SPEECH[Síntese e reprodução local]
  SPEECH --> LISTEN
  SPEECH -->|Usuário fala| STOP[Parar voz e interromper turno]
  STOP --> END
```

### Imagens: requisito obrigatório do MVP

- Entrada inicial: PNG, JPEG e WebP estáticos, dentro dos formatos e limites aceitos pelo conector/modelo. Mostrar quantidade e tamanho máximos antes do envio; validar conteúdo, dimensões e tamanho real do arquivo.
- Copiar o anexo para a área de dados local no momento da seleção/colagem. Preservar rascunhos com anexos mesmo se o arquivo original for movido ou apagado.
- Enviar os bytes da imagem ou uma referência local aceita pelo protocolo, nunca apenas o nome do arquivo como texto. Manter a ordem de texto e imagens da mensagem.
- Disponibilizar a ação “Gerar imagem” junto ao campo da mensagem para tornar explícita a operação. Mostrar progresso indeterminado enquanto o provedor trabalha, sem inventar percentual ou tempo restante.
- Resultado: uma ou várias imagens na resposta, com miniatura e original preservado; exibir conta, provedor e modelo/ferramenta de imagem reportados. A conclusão de uma resposta textual não prova que o arquivo foi recebido.
- Imagens geradas ficam disponíveis no histórico após reinício, sem depender de URL temporária. Se o resultado não puder ser recuperado, indicar falha de obtenção e permitir tentar recuperar sem gerar novamente quando o protocolo permitir.
- Reutilizar imagem enviada ou gerada como anexo de uma nova mensagem. Edição generativa dedicada, como máscaras e pincéis, fica para depois.
- O catálogo distingue `imageInput` de `imageGeneration`; aceitar imagens não implica poder gerá-las. Ao fixar modelo incompatível, explicar a limitação e oferecer seleção explícita de uma combinação compatível.
- O modelo de conversa e o modelo usado pela ferramenta de imagem podem ser diferentes. A fixação do modelo de conversa não promete selecionar o modelo interno de geração quando o provedor não expuser esse controle.
- Gerar e visualizar imagens de ponta a ponta é condição de aceite, não apenas apresentar um visualizador de arquivos. Se nenhuma conta/conector de assinatura disponível passar nesse fluxo, o MVP permanece incompleto até resolver a integração ou o usuário redefinir o escopo.

## 4. Seleção de modelo e conta

Separar dois controles, ambos na aba “Modelos e contas” à esquerda: modelo e conta. “Forçar modelo” é uma política de roteamento aplicada ao identificador do modelo, não uma instrução textual no prompt.

| Modo | Comportamento |
| --- | --- |
| Modelo fixo + conta automática | Usa exatamente o modelo escolhido; seleciona uma conta elegível do mesmo provedor. |
| Modelo fixo + conta fixa | Usa apenas a combinação escolhida. Se indisponível, informa o motivo. |
| Modelo automático + conta automática | Segue uma lista de preferência configurada pelo usuário, considerando acesso e quotas. |

O padrão será modelo fixo com conta automática. O modo automático completo pode entrar depois do primeiro chat funcional, sem um modelo adicional para decidir o roteamento.

### Regras do roteador

1. Filtrar pelo provedor, modelo solicitado, conexão, política de conta e capacidades necessárias: texto, entrada de imagem ou geração de imagem.
2. Descartar quotas explicitamente esgotadas e respeitar todos os grupos/janelas aplicáveis.
3. Preferir a conta já vinculada à conversa, enquanto elegível, para preservar sessão e contexto.
4. Para novas conversas, seguir a prioridade do usuário; usar disponibilidade de quota como critério secundário apenas entre dados comparáveis.
5. Manter seleção e reserva de execução atômicas por conta/grupo, evitando que chats concorrentes ignorem a mesma restrição local. Essa reserva não representa uma previsão de tokens consumidos.
6. Começar com uma geração ativa por conta. Contas distintas e independentes podem responder em paralelo; contas do mesmo grupo podem ter fila compartilhada.
7. Sem conta elegível, manter a mensagem pendente e explicar a restrição. Não enviar quando a quota renovar sem ação do usuário no MVP.

Quota desconhecida não significa esgotada nem ilimitada: permitir envio pela prioridade configurada, sujeito à resposta do provedor.

Falha de autenticação pede reconexão. Falha transitória admite tentativas limitadas com espera progressiva. Limite explícito marca o grupo afetado e respeita o reset informado. Um HTTP 429 isolado não é prova de esgotamento da assinatura.

Na seleção automática de conta, permitir outra conta elegível quando houver rejeição explícita antes da geração. Em timeout de resultado incerto, exigir tentativa manual. Depois de texto parcial, preservar a resposta e oferecer nova tentativa separada, sem concatenar respostas de contas diferentes.

Aplicar essas mesmas regras às imagens. Uma geração de resultado incerto não deve ser repetida automaticamente em outra conta. Não criar uma quota independente de imagens quando o provedor informar consumo compartilhado; preservar as janelas e os grupos reais.

No modo fixo, impedir fallback de modelo no conector quando houver suporte. Verificar os metadados da execução. Se o cliente não permitir garantir esse comportamento, indicar “seleção solicitada; execução não confirmada” e registrar a limitação; não anunciar garantia que o cliente não entrega.

## 5. Continuidade e quotas compartilhadas

A conversa exibida pertence ao IAMaster. Sua sessão técnica pertence a uma combinação de provedor, conta e sessão remota/local do cliente.

- Manter a mesma sessão enquanto a combinação continuar válida.
- Ao trocar de conta ou provedor, criar nova sessão e enviar o histórico multimodal compatível com o destino, incluindo os anexos necessários. Não presumir portabilidade de IDs de sessão.
- Se o destino não aceitar imagens ou exceder os limites de anexos, explicar o impedimento e permitir escolher outro modelo ou iniciar uma conversa apenas textual. Não descartar imagens silenciosamente nem substituí-las por descrições sem decisão do usuário.
- Registrar a troca na conversa. Para trocar entre provedores ou entre perfis pessoal/trabalho, pedir confirmação específica antes de transmitir o histórico ao destino.
- Se o histórico exceder a capacidade de contexto, pedir uma decisão entre nova conversa e resumo. Resumir pode consumir quota; não fazê-lo silenciosamente no MVP.
- O consumo em CLI, IDE ou aplicativos externos pode afetar o mesmo saldo. Mostrar dados do provedor com sua data, sem tratar o contador local como saldo oficial.
- Uma conta conectada duas vezes não deve parecer duas assinaturas. Deduplicar identidade e workspace quando esses dados forem confiáveis.
- Identificar quota compartilhada por provedor + identidade do titular da quota/workspace + bucket, quando documentado. Buckets com o mesmo nome em contas independentes não provam compartilhamento.
- Se a relação de quota não for identificável, permitir associação manual sinalizada como configuração do usuário. Não assumir que todos os membros de uma organização compartilham quota.

## 6. Arquitetura proposta

Escolha aprovada para o MVP: **Tauri 2 + Rust + React/TypeScript + SQLite**. Rust implementa o harness: contas, identidade, quotas, sessões, roteamento, filas, persistência, supervisão dos clientes oficiais e coordenação do áudio. React/TypeScript implementa a interface, Markdown, imagens e controles de conversa. O Tauri utiliza WebView2 no Windows; o pacote deve verificar e provisionar esse runtime quando necessário. [Tauri](https://v2.tauri.app/start/), [WebView2 no Windows](https://v2.tauri.app/reference/webview-versions/).

Usar tarefas assíncronas no Rust para I/O de processos e protocolos, com filas limitadas e cancelamento explícito. SQLite e inferência pesada não podem bloquear a interface nem o executor de tarefas de I/O. Separar motores locais de transcrição, VAD e síntese por fronteiras de processo quando isso melhorar isolamento e cancelamento; não reescrever os motores em Rust como condição do projeto. Clientes oficiais e componentes de inferência continuam com seus próprios runtimes; o núcleo do IAMaster não dependerá do serviço Node do protótipo.

Não usar Pi como motor, dependência ou alternativa de execução. Manter adaptadores próprios para os protocolos dos clientes oficiais. Fixação de modelo, isolamento de contas, quotas e transição de turnos permanecem sob controle do harness Rust.

```mermaid
flowchart TB
  UI[React no Tauri: abas à esquerda e chat à direita] --> IPC[Comandos e canais tipados do Tauri]
  IPC --> CORE[Harness Rust: sessões, filas e roteamento]
  CORE --> DB[(SQLite: histórico e metadados)]
  CORE --> MEDIA[Arquivos locais: imagens, áudios e miniaturas]
  UI --> AUDIO[Captura de microfone e prévia de áudio]
  AUDIO --> STT[Transcrição local em processo separado]
  STT --> CORE
  CORE --> TTS[Síntese local de voz em processo separado]
  TTS --> MEDIA
  TTS --> PLAYER[Player de resposta falada]
  PLAYER --> UI
  CORE --> QUOTA[Estado das quotas por grupo]
  CORE --> CODEX[Adaptador Codex: processo por conta]
  CORE --> CLAUDE[Adaptador Claude: perfil por conta]
  CODEX --> CP[Cliente oficial / provedor]
  CLAUDE --> AP[Cliente oficial / provedor]
```

Sem servidor próprio, sincronização em nuvem ou conta IAMaster no MVP.

### Migração do protótipo existente

A etapa 1 foi retomada na arquitetura Rust/Tauri. Preservar código, evidências, fixtures e dados locais do protótipo Electron. Os comandos principais agora executam Tauri; o serviço Node anterior permanece somente como referência e nos testes históricos.

Quando o usuário autorizar a retomada, criar a estrutura Rust/Tauri, reaproveitar componentes React compatíveis e portar os contratos, adaptadores, roteamento e persistência para Rust. Substituir preload/IPC Electron por comandos/canais Tauri, sem manter dois núcleos concorrentes. Preservar os cenários dos testes como especificação, adaptando-os à implementação Rust.

Antes de reutilizar dados do protótipo, definir migração versionada e backup de SQLite/mídias. Não copiar ou importar credenciais automaticamente nem alterar os perfis padrão dos clientes oficiais. A migração só termina quando os fluxos reais e os critérios de aceite forem verificados novamente no Tauri; os resultados do Electron ficam registrados como evidência histórica.

### Módulos

| Módulo | Responsabilidade |
| --- | --- |
| Accounts | Cadastro local, login oficial, identidade e estado da conta. |
| Providers | Adaptadores independentes de protocolo e normalização de eventos. |
| ModelCatalog | Modelos por conta, capacidades de entrada e geração de imagens e seleção disponível. |
| Quotas | Snapshots, janelas, grupos e obsolescência dos dados. |
| Router / Scheduler | Seleção, vínculo de sessão e filas por conta/grupo. |
| Conversations | Mensagens, rascunhos, sessões e exportação. |
| MediaStore | Validar, armazenar e servir imagens, áudios e miniaturas; copiar, salvar e exportar. |
| AudioCapture | Permissões, dispositivo, gravação limitada, nível de entrada, prévia e encerramento da captura. |
| Transcription | Motor local, preparação do áudio, transcrição, cancelamento, idioma e estado do download de pesos. |
| SpeechSynthesis | Preparação do texto, motor/voz local, síntese, fila, cancelamento e cache dos arquivos de resposta. |
| AudioPlayback | Reprodução única, pausa, continuar, parar, volume e interação com a captura de microfone. |
| VoiceConversation | Estado da sessão contínua, VAD, fim de fala, envio automático, controle de eco, interrupções e filas de narração por trecho. |
| ProcessSupervisor | Em Rust, iniciar, interromper e encerrar processos; detectar falhas e versões. |

Contrato dos adaptadores: conectar, desconectar, ler identidade, consultar capacidades/modelos, obter quotas quando suportado, iniciar/retomar sessão, enviar mensagem multimodal, solicitar geração de imagem e interromper execução. A geração pode usar a ferramenta oficial durante um turno; não pressupõe um endpoint separado. Capacidades explícitas diferenciam dados indisponíveis de erros.

Eventos normalizados: início de execução, fragmento de texto, início de geração de imagem, imagem recebida, falha de obtenção de imagem, atualização de quota, conclusão, cancelamento, falha e autenticação necessária. Eventos locais adicionais: captura iniciada/finalizada, transcrição iniciada/concluída/cancelada, fala detectada/finalizada, trecho pronto para narrar, reprodução iniciada/interrompida e sessão contínua pausada/encerrada. Identificar sessão, intervenção e execução nos eventos para rejeitar resultados tardios após interrupção. Eventos desconhecidos não devem derrubar o aplicativo.

### Persistência mínima

| Entidade | Dados principais |
| --- | --- |
| Account | ID, provedor, apelido, identidade/workspace, perfil local, prioridade, estado. |
| AccountModel | Conta, ID do modelo, capacidades, última verificação. |
| QuotaGroup / AccountQuotaGroup | Identidade da quota e associação das contas. |
| QuotaSnapshot | Grupo, janela, uso/limite opcionais, reset, fonte e horário da coleta. |
| Conversation | Título, modo de seleção, conta/modelo fixados e datas. |
| SessionBinding | Conversa, conta, provedor, ID de sessão e motivo da troca. |
| Message / Run | Texto, papel, estado, modelo solicitado/reportado, conta, tentativa e erro. |
| MediaAsset | ID, hash, tipo imagem/áudio, MIME, dimensões ou duração, tamanho, caminho interno, miniatura opcional, origem e estado de obtenção. |
| MessagePart | Mensagem, ordem, tipo texto/imagem/áudio e referência a MediaAsset; distingue mídia local do conteúdo enviado ao provedor. |
| Transcription | Áudio de origem, texto reconhecido, texto revisado/enviado, idioma, motor/modelo local, estado e erro. |
| SpeechOutput | Resposta de origem, hash do texto narrado, motor/modelo/voz, velocidade, arquivos de áudio, ordem dos trechos e estado. |
| VoiceSession / VoiceTurn | Chat, modo, datas, intervenção, transcrição enviada, execução correspondente, causa de interrupção, trechos reproduzidos e tempos de cada etapa. Sem reativação automática ao restaurar o estado. |
| Draft | Conversa, texto e última alteração. |

Armazenar binários fora do SQLite, em diretório privado da aplicação; manter referências no banco. Escrever arquivos de forma atômica. Exclusão de chat remove apenas mídias sem outras referências, incluindo rascunhos; exportação inclui cópias dos arquivos, sem credenciais ou URLs autenticadas.

Salvar mensagem do usuário e execução antes do envio. Persistir texto parcial em intervalos curtos e concluir em transação. Usar IDs únicos para deduplicar eventos e impedir duplicação no histórico após reinício. Não prometer execução remota exatamente uma vez quando o protocolo não oferecer essa garantia.

## 7. Execução local e proteção dos dados

- Interface web sem acesso direto aos processos, credenciais ou disco. Expor somente comandos Tauri necessários, com validação no Rust, capabilities por janela, escopos de recursos e CSP restrita. Renderizar Markdown sem executar HTML ou código; não conceder shell genérico à UI. [Capabilities do Tauri](https://v2.tauri.app/security/capabilities/).
- Processos filhos recebem ambiente próprio por conta. Não modificar o ambiente global nem substituir a sessão padrão dos clientes do usuário.
- Inicialização sem janela de terminal, exceto quando o fluxo oficial de login exigir interação visível. Login pode ser sequencial mesmo com contas conectadas simultaneamente.
- Prompts seguem por stdin/protocolo, sem composição de comandos de shell ou exposição na linha de comando.
- Credenciais gerenciadas pelos clientes oficiais permanecem sob gestão deles. Proteger perfis com permissões do usuário Windows; não copiar esses arquivos para SQLite, logs ou exportações.
- Para segredos que a aplicação venha a possuir, usar o armazenamento de credenciais nativo do Windows por integração Rust, com identificação por perfil e sem fallback silencioso para texto puro. Credenciais dos clientes oficiais continuam sob gestão deles; não transportar tokens pela ponte Tauri.
- SQLite contém o histórico local; criptografia integral do histórico não está implícita no uso de SQLite e deverá ser requisito separado se desejada.
- Executar clientes em diretório próprio, com ferramentas gerais, plugins, MCP e hooks desativados conforme as capacidades verificadas. Permitir apenas a ferramenta oficial necessária à geração de imagens e o acesso aos anexos/saídas de mídia definidos pelo aplicativo. No Claude, a CLI documenta controles de ferramentas; validar também extensões. [Referência da CLI](https://code.claude.com/docs/en/cli-reference).
- Não habilitar execução irrestrita para eliminar diálogos. Se o cliente não puder operar com as permissões limitadas a chat e imagens, bloquear o recurso até resolver a restrição.
- Renderizar mídias por IDs internos e caminhos validados dentro do MediaStore, sem permitir acesso arbitrário ao disco pela interface. Importar apenas imagens que decodifiquem corretamente; SVG/HTML executável fica fora dos anexos do MVP.
- Permitir captura de áudio apenas à interface local confiável e mediante ação no botão Mic ou “Conversar por voz”. Neste último, a ativação autoriza a escuta e o envio automático durante a sessão visivelmente ativa; pausar/encerrar revoga essa atividade. A permissão da aplicação não substitui a configuração de privacidade do microfone no Windows. Não enviar a gravação à nuvem no caminho padrão de transcrição local.
- Diagnóstico local com versão dos clientes e categoria do erro, sem conteúdo das conversas ou segredos por padrão.
- Ao atualizar um cliente oficial, executar verificação de compatibilidade do protocolo. Incompatibilidade deve preservar acesso ao histórico e mostrar qual conector precisa de ajuste.

## 8. Entrega em 3 etapas

As três etapas compõem o mesmo MVP. A conclusão depende das entregas e critérios abaixo, sem estimativas de prazo.

**Estado de execução:** base Rust/Tauri da etapa 1 implementada, com validações autenticadas pendentes. O usuário autorizou explicitamente iniciar a etapa 2 mesmo sem validar os logins reais e, em 18/12/2026, iniciar a etapa 3 sem concluir os testes das anteriores. Etapas 2 e 3 em desenvolvimento, com testes automatizados aprovados em 18/12/2026 e validação manual pendente. Avançar não transforma as pendências das etapas anteriores em aprovações.

### Etapa 1 — Base Windows, contas e chat

**Estado: em desenvolvimento, retomada por instrução explícita do usuário.** A etapa ainda não está concluída.

**Entrega:** aplicação desktop Tauri 2, com núcleo Rust e interface React/TypeScript, abas Conversas e Modelos e contas à esquerda e chat à direita; integração dos clientes oficiais; perfis e processos isolados; múltiplas contas conectadas; catálogo de modelos; fixação de modelo/conta; distribuição automática entre contas elegíveis; quotas individuais e compartilhadas; streaming, cancelamento, rascunhos, busca e histórico local em SQLite. Portar e revalidar o protótipo conforme a seção 6, preservando o trabalho existente.

Começar pela prova de conceito dos conectores, incluindo login/logout isolados, retomada, modelo efetivo e leitura de quotas. Antes de consolidar a arquitetura, demonstrar também os caminhos técnicos de entrada/geração de imagens, transcrição/narração pt-BR, fim de fala, streaming e interrupção que serão completados nas etapas seguintes. Escolher os motores locais com medições no Windows alvo e registrar limitações de protocolo, eco e desempenho.

**Critério de conclusão:** conversar com Claude e Codex, manter contas simultâneas sem sobrescrever credenciais, executar chats em contas independentes em paralelo, respeitar modelo/conta fixados e recuperar histórico após reinício. As integrações necessárias às próximas etapas devem ter viabilidade demonstrada ou impedimento explicitamente registrado.

Se um conector não passar na prova de conceito, resolver a integração ou ajustar o escopo explicitamente antes de anunciar suporte completo. A ausência de quota consultável não impede o chat, mas exige que o produto apresente o dado como indisponível ou desatualizado.

### Etapa 2 — Imagens e mensagens de áudio

**Estado: iniciada por autorização explícita do usuário, mesmo com os logins reais pendentes.** Implementação e limites em [registro da etapa 2](etapa-2-desenvolvimento.md). Testes automatizados aprovados em 18/12/2026; validação manual pendente.

**Entrega:** envio de imagens por arquivo, colagem e arrastar; geração de imagens pelo conector de assinatura compatível; visualização, zoom, copiar, salvar e reutilizar imagens; persistência das mídias. Botão Mic com gravação, prévia, descarte, transcrição local revisável e envio; respostas faladas locais em pt-BR, leitura automática configurável e controles de reprodução. Incluir seleção de dispositivo/voz, provisionamento dos modelos locais e exportação do histórico com imagens e áudios.

**Critério de conclusão:** enviar imagens para análise em ambos os conectores compatíveis e gerar/recuperar ao menos uma imagem por assinatura elegível; enviar uma mensagem gravada a Claude ou Codex e ouvir a resposta com voz local. Mídias, rascunhos e transcrições permanecem disponíveis após reinício, e falhas de captura/síntese não perdem o texto nem provocam reenvio do prompt.

### Etapa 3 — Conversação para brainstorm e entrega Windows

**Estado: iniciada por autorização explícita do usuário, com as pendências das etapas 1 e 2 registradas.** Implementação, limitações e testes pendentes em [registro da etapa 3](etapa-3-desenvolvimento.md); instalador em [instalação no Windows](instalacao-windows.md).

**Entrega:** modo Conversar por voz com sessão contínua, detecção de fim de fala, envio automático da transcrição final, narração de trechos estáveis durante streaming, interrupção pela fala, controle de eco e estilo Brainstorm opcional. Completar tratamento de falhas, filas e eventos tardios; validar quotas, cancelamento, troca de chat e bloqueio/suspensão do Windows. Preparar instalador Tauri para Windows, provisionamento de WebView2 quando necessário, diagnóstico de dependências, motores/modelos locais e documentação curta; assinar o instalador se houver certificado. [Empacotamento Windows](https://v2.tauri.app/distribute/windows-installer/).

**Critério de conclusão:** realizar um brainstorm com várias intervenções sem clicar em Enviar, interromper a resposta para mudar o rumo da conversa e preservar o histórico correto. Verificar latência e eco no hardware de referência, identificando limitações dos conectores/dispositivos. O pacote instala em Windows sem ambiente de desenvolvimento, provisiona os componentes locais, encerra a escuta corretamente e atende aos critérios de aceite da seção 9.

## 9. Critérios de aceite do MVP

1. Manter pelo menos duas contas do mesmo provedor conectadas sem sobrescrever credenciais.
2. Gerar em contas independentes simultaneamente e alternar entre chats sem perder respostas.
3. Fixar um modelo e nunca selecionar outro silenciosamente na camada do aplicativo.
4. Fixar uma conta e impedir o roteador de usar outra.
5. Exibir todas as janelas de quota recebidas, com fonte e horário; tratar valores ausentes e expirados.
6. Duas contas do mesmo grupo não duplicam o saldo nem ignoram a fila compartilhada.
7. Uma falha ou logout em uma conta não afeta as demais.
8. Reabrir o app preserva histórico e texto parcial, sem reenviar prompts automaticamente.
9. Troca de provedor mantém vínculo explícito e só transmite histórico após confirmação.
10. Modelos e mensagens não podem executar comandos ou acessar arquivos arbitrários; só a ferramenta oficial de imagem e as mídias autorizadas ficam disponíveis.
11. Instalador funciona em um usuário Windows sem ambiente de desenvolvimento, informando claramente as dependências oficiais necessárias.
12. Anexar imagem por arquivo, arrastar ou colar; visualizar e remover antes do envio; enviar de fato ao modelo e receber uma análise correta em ambos os conectores compatíveis.
13. Gerar ao menos uma imagem por um conector de assinatura elegível e apresentá-la na conversa com o arquivo original recuperado. Verificar múltiplos resultados quando suportados.
14. Ampliar, copiar e salvar imagens enviadas e geradas; manter visualização após reinício e após apagar o arquivo de entrada original.
15. Roteamento considera capacidades de imagem e respeita modelo/conta fixados, sem troca silenciosa ou reenvio automático de uma geração com resultado incerto.
16. Tratar arquivo inválido, formato/tamanho incompatível, mídia ausente e falha de obtenção com erro claro e sem perder o restante do chat.
17. Exportar conversa com suas imagens e excluir mídias sem afetar outros chats que as reutilizem.
18. Concentrar novos chats, histórico, modelos, contas e limites nas abas da barra esquerda. Alternar abas ou recolher a barra preserva conversa, rascunho, anexos e geração, mantendo a área direita dedicada ao chat.
19. Clicar em Mic para iniciar e parar uma gravação com duração visível; ouvir, descartar, revisar a transcrição e enviar para Claude ou Codex respeitando o modelo/conta fixados.
20. Preservar no histórico o áudio reproduzível e a transcrição efetivamente enviada após reinício, inclusive na exportação; não apresentar o envio da transcrição como análise direta do áudio pelo modelo.
21. Tratar permissão negada, desconexão do microfone, silêncio e falha de transcrição sem perder o rascunho nem enviar mensagens automaticamente.
22. Parar a captura ao sair/trocar de chat e liberar o dispositivo; validar o limite de gravação e a transcrição local em pt-BR sem chave de API adicional.
23. Ouvir respostas de Claude e Codex com voz local pt-BR sem chave de API adicional, com pausa, continuar, parar e salvar; validar em Windows sem GPU dedicada.
24. Habilitar/desabilitar leitura automática por conversa e garantir que apenas uma resposta seja reproduzida por vez; iniciar Mic interrompe a fala.
25. Reproduzir áudios de resposta salvos após reinício, exportá-los com o chat e tratar falha/cancelamento de síntese sem perder texto nem reenviar prompts.
26. Concluir o fluxo Mic → transcrição → resposta textual → narração local com identificação correta de quais dados foram enviados ao provedor.
27. Ativar Conversar por voz e completar várias intervenções de brainstorm sem clicar em Enviar, com uma transcrição final e uma requisição por intervenção, respeitando pausas naturais e sem enviar silêncio.
28. Iniciar narração por trechos estáveis antes do fim da resposta textual nos conectores que os expuserem; medir latência nos dois provedores e identificar claramente os casos com leitura somente após conclusão.
29. Interromper a voz ao voltar a falar, cancelar a execução anterior quando suportado, preservar a nova fala e impedir reprodução de trechos/eventos tardios da resposta interrompida.
30. Não disparar turnos a partir da própria voz sintetizada no hardware de referência; validar com fones e alto-falantes e apresentar modo de apertar para falar quando houver limitação do dispositivo.
31. Pausar/encerrar ou bloquear/suspender o Windows libera captura e impede envios/reprodução automáticos; reabrir o aplicativo exige reativar a sessão explicitamente.
32. Esgotamento de quota, reconexão, erros de rede e confirmação de transferência de histórico pausam a sessão sem trocar silenciosamente o modelo, duplicar envios ou perder a intervenção pendente.

Validação: testes do roteador e da concorrência com cenários de limites compartilhados; testes dos parsers com eventos reais anonimizados; testes de persistência e referências de mídias; testes de integração de entrada/geração de imagens; testes de captura/transcrição com silêncio, cancelamento e mudança de dispositivo; testes da fila de síntese/reprodução, cache, VAD, fim de fala, interrupção, eventos tardios e eco; um fluxo completo de instalação, login, chat multimodal, mensagem por mic, resposta falada, brainstorm contínuo, bloqueio/suspensão, salvar imagem, exportação e reabertura no Windows. Evitar testes que apenas reproduzam componentes visuais.

## 10. Escopo posterior

O [plano de evolução do IAMaster](plano-harness.md) organiza projetos, assets, conhecimento, Harness global e por projeto, múltiplos modelos e equipes de agentes. A [especificação funcional](harness-especificacao.md) detalha os fluxos e critérios de aceite. A seção 8 deste documento registra as etapas originais do aplicativo.

Outros anexos (como PDFs e documentos e importação de arquivos de áudio externos), integrações nativas de voz em nuvem como Realtime, transcrição/síntese em nuvem, edição de imagens com máscaras/pincéis, animações e vídeo, sincronização, importação de histórico externo, múltiplas IAs respondendo à mesma mensagem, agentes com ferramentas gerais, gráficos de consumo e integrações adicionais. O primeiro produto deve resolver conexão simultânea, seleção confiável, quotas honestas, envio/geração/visualização de imagens, mensagens por microfone, respostas faladas locais, conversação contínua para brainstorm e histórico multimodal persistente.

## 11. Parâmetros a definir na implementação

- Quais planos e quantas contas estarão disponíveis para a prova de conceito.
- Necessidade de restringir transmissão automática de histórico entre perfis pessoal/trabalho.
- Necessidade de criptografia do histórico em disco e arquitetura Windows alvo.

Esses parâmetros não impedem o planejamento. Adotar inicialmente Windows x64, histórico local protegido pelas permissões do usuário Windows e confirmação para transmissão de histórico entre perfis pessoal/trabalho. O escopo confirmado é uso pessoal e distribuição entre contas, sem substituir assinaturas por APIs cobradas à parte.
