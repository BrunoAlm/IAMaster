# Etapa 3 — conversa por voz para brainstorm e entrega Windows

Estado: **implementação compilada e testes automatizados aprovados em 18/12/2026; validação manual, de latência/eco e do instalador pendentes**. Em 18/12/2026, o usuário autorizou iniciar a etapa 3 antes de concluir os testes das etapas 1 e 2. As pendências dessas etapas continuam abertas e estão listadas no fim deste registro. Avançar não as transforma em aprovações.

## Alterações no código

### Núcleo Rust

- `VoiceSession` e `VoiceTurn` persistidos no SQLite (versão 3, com backup consistente das versões 1 e 2 antes da migração). Cada intervenção guarda o áudio, a transcrição enviada, a execução correspondente, o estado, os trechos narrados e os tempos de cada etapa.
- Uma única sessão ativa no aplicativo, vinculada a uma conversa. Para ativar, é preciso ter um modelo fixado, a conversa ociosa e os motores locais de transcrição e voz instalados.
- Fala finalizada → transcrição local (Whisper) → envio automático pelo mesmo roteador, com o mesmo modelo/conta fixados e as mesmas quotas. O rascunho digitado não é alterado. A mensagem do usuário guarda o áudio e o texto; o provedor recebe somente o texto.
- Silêncio ou ruído sem fala reconhecida é descartado: não é enviado nem armazenado.
- Uma falha de transcrição, quota esgotada, conta indisponível ou necessidade de confirmar transferência **pausa a sessão**. A fala e a transcrição vão para o rascunho, para revisão. Nada é reenviado quando a quota renova; retomar exige ação do usuário.
- Uma fala de cinco minutos é encerrada e vai para o rascunho, com transcrição normal e envio manual. Ela não é fragmentada nem enviada automaticamente.
- Narração por trechos estáveis durante o streaming: somente frases completas do texto da resposta. Trechos curtos são agrupados e blocos de código e endereços de links são omitidos, mesmo entre deltas. A síntese de cada trecho entra numa fila local ordenada, compartilhada com o STT e limitada a 32 trechos pendentes.
- Interrupção: cancela a execução ativa ou enfileirada e os trechos pendentes. Marca o turno como interrompido e registra o momento em que o áudio parou. Texto e áudio tardios da execução interrompida são descartados.
- A próxima fala fica retida até a execução anterior da conversa chegar a um estado terminal; só então é enviada. Se o cancelamento não for confirmado, ela continua pendente e a interface mostra “Aguardando o fim da resposta anterior”.
- Pausar libera o microfone, cancela transcrições e narração pendentes e silencia a resposta em andamento, sem cancelá-la. Encerrar também interrompe o turno ativo. Falas ainda não enviadas vão para o rascunho.
- Bloquear o Windows encerra a sessão: o estado é consultado a cada 2 s via `WTSQuerySessionInformationW`, sem alterar nada no sistema. Excluir a conversa ou fechar o aplicativo também encerra a sessão. Ao reabrir, sessões abertas são marcadas como encerradas e nada é reativado.
- Estilo Brainstorm opcional por conversa: orientação de formato enviada junto ao turno (respostas curtas, poucas ideias por vez, uma pergunta). Não usa modelo adicional nem gera resumos.
- Comando de diagnóstico: versão do WebView2, clientes oficiais encontrados, motores locais, versão do aplicativo e sistema.

### Interface

- Painel “Conversar por voz” no chat, com confirmação explícita do envio automático, modelo/conta e opção Brainstorm.
- Estados exibidos: Ouvindo, Ouvindo você, Transcrevendo, Aguardando resposta, Aguardando o fim da resposta anterior, Respondendo, Pausado, Microfone silenciado e Falha.
- Controles por botão e teclado: silenciar (Alt+M), pausar/retomar (Alt+P), encerrar (Alt+E), terminar a fala manualmente e interromper a resposta.
- Captura contínua em AudioWorklet com quadros de 32 ms, cancelamento de eco, supressão de ruído e controle automático de ganho do WebView2. Um pré-buffer de 400 ms evita cortar a primeira sílaba. Amostras não atravessam a ponte Tauri como JSON; só a fala finalizada segue em WAV pelo canal binário.
- Detector de fala local substituível, com energia adaptativa, cruzamentos por zero e histerese. Durante a narração, a interrupção exige fala mais alta e mais longa (cerca de 256 ms). O silêncio que conclui a fala é configurável de 0,6 s a 2,5 s (padrão 1 s).
- Modo “Apertar para falar” (botão ou barra de espaço) para dispositivos em que o eco não é separado com confiabilidade.
- Fila de reprodução estritamente ordenada, uma reprodução por vez. A leitura automática e o botão Ouvir ficam desabilitados durante a sessão. O Mic e o envio manual também ficam bloqueados enquanto a escuta está ativa.
- Trocar de conversa, fechar a janela, suspensão detectada (intervalo maior que 8 s entre ticks) ou microfone desconectado encerram a sessão.
- No histórico, as respostas indicam “Interrompida pela sua fala” e quantos trechos foram narrados, e as falas indicam que o provedor recebeu somente o texto.
- Latência por sessão, com mediana e p95: fim da fala → transcrição, → primeiro trecho, → primeiro áudio, além do número de interrupções.

### Entrega Windows

- Instalador NSIS por usuário, em português do Brasil, com instalação do WebView2 via bootstrapper quando ausente: `npm run bundle`. Saída em `src-tauri/target/release/bundle/nsis`.
- Assinatura: **não configurada** por falta de certificado. Ver [instalação no Windows](instalacao-windows.md).
- Motores locais continuam com download inicial verificável (SHA-256) em Configurações. Os clientes oficiais Codex e Claude Code não são empacotados; o diagnóstico indica se foram encontrados.

## Limitações conhecidas

- O detector de fala é heurístico. **Silero VAD (ONNX) ainda não foi avaliado**; a interface `SpeechDetector` permite substituí-lo.
- Controle de eco depende do AEC do WebView2 com o áudio reproduzido pela própria página. Sem medição em alto-falantes, não há garantia; o modo apertar para falar é a alternativa.
- Cada trecho narrado executa o motor Piper como processo próprio. Isso acrescenta latência por trecho, ainda não medida.
- Se um conector só expuser texto estável no fim, a narração começa somente após a conclusão. Os deltas de texto de Claude e Codex ainda não foram validados com contas reais quanto a revisões ou texto não destinado ao usuário.
- “Narrado” significa reprodução iniciada; um trecho cortado no meio conta como narrado.
- A detecção de suspensão pela interface é aproximada. O bloqueio é detectado pelo núcleo.

## Verificações preparadas e pendências

Novos testes Rust: divisão de trechos estáveis (frases, agrupamento, código entre deltas, UTF-8, texto longo), envio automático sem alterar o rascunho, narração durante streaming, interrupção com eventos tardios e retenção da próxima fala, descarte de silêncio, pausa por falha de transcrição e por quota sem reenvio, bloqueio do Windows encerrando a sessão, reabertura sem reativação, estilo Brainstorm e sessão única.

### Resultado da rodada de 18/12/2026

Executada com o BDO aberto, por autorização explícita do usuário para esta rodada: `IAMASTER_ALLOW_SHARED_CPU=1` faz o limitador compartilhar um núcleo com o jogo, mantendo prioridade mínima e um núcleo lógico. A afinidade do jogo não foi alterada. Em 19/12/2026, o usuário removeu a restrição de CPU ligada ao BDO: compilações e motores locais usam a CPU normalmente. O limitador foi removido.

| Comando | Resultado |
| --- | --- |
| `npm run typecheck` | Aprovado após corrigir dois `useRef` da etapa 2 (React 19 exige valor inicial). |
| `npm run check:rust` | Aprovado, sem avisos, após corrigir quatro erros: empréstimo duplo em `turn_parts` (etapa 3) e inferência de tipos em `media.rs`/`engines.rs` (etapa 2). A chamada `WTSQuerySessionInformationW` compilou. |
| `npm test` | **29 testes aprovados**, incluindo os 11 novos da etapa 3 e os da etapa 2. |
| `npm run smoke` | Aprovado (`.utmp/smoke-tauri-1797649113343`). Revelou um erro da etapa 2: o Vite embutia o AudioWorklet como `data:`, bloqueado pela CSP. Corrigido em `vite.config.ts`, e o Mic com microfone sintético passou. |
| `npm run legacy:test` | 23 testes históricos aprovados. |

Instalador: gerado e testado em 19/12/2026 (instalar, abrir, diagnóstico, desinstalar); detalhes em [instalação no Windows](instalacao-windows.md). Não executados: `format`/`format:rust` e o smoke específico da conversa por voz. O smoke atual cobre Mic, mídias e reinício, não a sessão contínua.

Validação manual pendente, no hardware de referência:

1. Brainstorm com várias intervenções sem clicar em Enviar, nos dois provedores; uma requisição por intervenção e silêncio não enviado.
2. Interromper a narração falando: voz para, resposta cancelada, nova fala preservada e nada da resposta anterior volta a tocar.
3. Eco com fones e com alto-falantes; confirmar se a própria voz sintetizada dispara turnos. Avaliar o modo apertar para falar.
4. Medir mediana e p95 de fim de fala, transcrição, primeiro trecho, primeiro áudio e parada ao interromper; definir metas.
5. Pausar, encerrar, trocar de chat, bloquear e suspender o Windows: microfone liberado e nada reativado ao voltar.
6. Quota esgotada, reconexão, rede e confirmação de transferência pausando a sessão sem duplicar envios.
7. Instalar o NSIS em um usuário Windows sem ambiente de desenvolvimento; WebView2, diagnóstico, download dos motores, desinstalação.
8. Comparar Silero VAD com o detector atual.

## Pendências herdadas (não resolvidas por esta etapa)

- **Etapa 1:** logins reais e renovação concorrente, duas contas do mesmo provedor, fixtures reais anonimizadas, deduplicação por identidade, modelo efetivo e restrição de ferramentas validados com contas autenticadas. Ver [etapa 1](etapa-1-tauri.md).
- **Etapa 2:** compilação e testes das alterações multimodais, STT/TTS medidos em CPU, imagens de entrada nos dois provedores, geração Codex em conta elegível, licença de redistribuição dos motores e comparação com Kokoro. Ver [etapa 2](etapa-2-desenvolvimento.md).

## Correções de 19/12/2026 (uso real)

- **Modelos Claude automáticos:** ao atualizar a conexão, o app lê o catálogo do Claude Code pela requisição `initialize` do modo `stream-json`, sem enviar mensagem nem consumir cota. A conta Pro informou 12 modelos. Os aliases (`default`, `opus`…) viram IDs completos; modelos adicionados à mão continuam como complemento. Teste do parser incluído (30 testes Rust).
- **Rolagem da conversa:** o grid da janela crescia com o conteúdo, empurrando o compositor para fora da tela depois de respostas longas. Agora a linha tem a altura da janela (`minmax(0, 1fr)`) e só a lista de mensagens rola; verificado com 4000 px de conteúdo.
- **Rolagem do compositor:** anexos e o painel de voz rolam dentro da área do compositor (até 62% da altura), e a miniatura do rascunho ficou menor. Antes, uma imagem empurrava o campo de texto para fora da janela.
- **Modo escuro:** cores do CSS convertidas em variáveis (`src/renderer/theme.css`), tema escuro derivado da paleta clara. Em Configurações → Aparência: seguir o Windows (padrão), Claro ou Escuro.
