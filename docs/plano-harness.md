# IAMaster — projetos, Harness, múltiplos agentes e modelos

**Plano de evolução para Windows • 29/12/2026.** Consulte a [implementação e validação](harness-implementacao.md) para distinguir o que já funciona dos critérios ainda pendentes. O plano parte do [aplicativo atual](../README.md) e preserva o [plano Windows](plano-aplicacao-windows.md) como registro das entregas anteriores. A [especificação funcional](harness-especificacao.md) detalha telas, exemplos, ferramentas candidatas e testes. A numeração das etapas abaixo pertence a esta evolução.

## 1. O que muda para quem usa

Começar pelo chat continua sendo suficiente. Uma conversa pode virar um projeto sem perder histórico. Dentro dele, o usuário organiza materiais e conhecimento, transforma métodos de trabalho em skills e escolhe se quer conversar com uma IA ou distribuir uma tarefa entre agentes. Pode mudar de modelo durante o trabalho mantendo o mesmo projeto.

**Exemplo completo.** Pelo microfone, o usuário começa uma história e cria um projeto a partir da conversa. Salva a ficha de uma personagem em Conhecimento e organiza ilustrações em Assets. Em outro chat, usa um agente local para levantar inconsistências. Escolhe quais trechos podem ir ao Claude para revisão e pede ao Codex uma segunda análise. Compara os resultados, aceita uma alteração no capítulo e salva o procedimento de revisão como skill do livro. Se decidir reutilizá-la, revisa uma cópia sem os detalhes da história e a promove ao Harness global.

O mesmo fluxo atende software, jogos, pesquisa, produção audiovisual e serviços. O padrão é um projeto vazio. Templates opcionais preenchem a árvore e sugerem habilidades. Nenhuma engine, integração, conta nova ou geração de mídia é requisito para organizar um projeto.

## 2. O que preservar

Levantamento do [README](../README.md), da interface e do núcleo Rust da versão indicada no [package.json](../package.json). A presença no código não comprova funcionamento com todas as contas reais. Permanecem as pendências dos registros de [base](etapa-1-tauri.md), [mídia](etapa-2-desenvolvimento.md) e [voz](etapa-3-desenvolvimento.md).

| Hoje | Como evoluir e verificar |
| --- | --- |
| [Chat Windows](../src/renderer/app.tsx), recentes, busca, rascunhos, atalhos, temas e seleção de modelo e conta | Manter nova conversa avulsa e Ctrl+N. Adicionar Projetos e Harness global sem duplicar chats. Validar teclado, barra recolhida e janela estreita |
| [Roteador](../src-tauri/src/router.rs), contas próprias Claude e Codex, prioridades, cotas, grupos, afinidade e fila | Toda chamada de agente passa pelo mesmo controle. Preservar conta fixada, consentimento de transferência e cota desconhecida como desconhecida. Não pressupor acesso a APIs pagas |
| [Modelos locais](../src/renderer/LocalModels.tsx), Ollama, detecção de hardware, catálogo, busca comunitária, compatibilidade, instalação assistida e cache | Manter os fluxos separados do projeto e o histórico do assistente isolado por modelo e conta. Não iniciar downloads ao importar skills. Identificar o hardware incluído no contexto atual e evitar replicá-lo para agentes que não precisam dele |
| [Núcleo](../src-tauri/src/core.rs), pesquisa web conforme conector e criação local de pasta por pedido direto | Preservar o comando direto atual. Distinguir pastas virtuais do projeto das pastas do Windows. Uma recomendação produzida por agente não equivale a pedido do usuário |
| Imagens anexadas, geração pelo Codex quando disponível, mídia local, gravação, transcrição, leitura e exportação | Manter a validação por modalidade e resultado real. Vincular mídia ao catálogo e testar exportação e exclusão. Gravações privadas não entram automaticamente na biblioteca |
| [Voz contínua](etapa-3-desenvolvimento.md), brainstorm, narração parcial, interrupção, apertar para falar e pausa | Um interlocutor audível. Em equipe, narrar a resposta consolidada. Interromper cancela a execução correspondente e seus trabalhos pendentes. Não ativar o microfone ao reiniciar |
| Tauri 2, React/TypeScript, Rust, [SQLite](../src-tauri/src/store.rs), diagnóstico, ambiente guiado, instalador e atualização Windows | Evoluir o aplicativo no lugar. Testar migração, instalação, atualização, restauração e uso offline com armazenamento separado |

## 3. Navegação e propriedade dos dados

| Entrada | Função |
| --- | --- |
| Nova conversa / Novo projeto | Conversar sem configuração prévia, criar projeto em branco ou aproveitar o chat atual |
| Recentes / Busca | Encontrar a mesma conversa por data ou projeto. Identificar o projeto no resultado |
| Harness global | Administrar preferências, instruções, agentes, equipes, skills, memórias, integrações, aprendizado e histórico do perfil |
| Projetos → projeto aberto | Conversas, Assets, Conhecimento e Harness do projeto. Mostrar tarefas em andamento e abrir seus detalhes no chat |
| Contas, modelos locais e configurações | Manter os controles existentes independentes de cada projeto |

**Dois níveis de Harness.** O global define padrões e limites. O projeto herda por referência, pode personalizar, desligar ou voltar ao padrão. Uma exceção de conversa vale só ali. O painel mostra a origem e o valor efetivo antes da alteração. As permissões resultam da interseção dos limites do perfil, projeto, agente, ferramenta e destino. Nenhuma herança autoriza enviar conteúdo privado.

**Conteúdo do projeto.** Assets reúne arquivos gerados, importados e vinculados, com subpastas virtuais, prévias, versões e origem. Conhecimento oferece páginas, subpáginas e blocos editáveis, links para assets e histórico. Salvar trechos de um chat não torna toda a conversa parte da base. Excluir o chat preserva o que foi salvo de forma independente. Arquivar o projeto interrompe novas tarefas e retira suas fontes da recuperação. Ao excluir, mostrar impactos e preservar arquivos externos.

## 4. Como o Harness prepara cada resposta

1. Identificar perfil, projeto opcional, conversa, agente, objetivo e destino real. Resolver instruções, vínculos e permissões antes de consultar fontes.
2. Separar histórico recente, memória estruturada, documentos, procedimentos e ferramentas. Memórias pessoais, decisões do projeto, experiências, notas privadas do agente e informações temporárias têm origem, validade e escopo.
3. Fazer RAG local sobre as fontes autorizadas. Começar por busca textual no SQLite e depois combinar com embeddings locais opcionais. Indexar por seção, versão e projeto. Trocar o modelo de conversa não exige mudar o índice. Revalidar fontes e ignorar índices obsoletos.
4. Montar o contexto para a janela e modalidades do destino. Priorizar pedido atual, restrições, decisões relevantes e materiais fixados. Exibir em **Contexto ativo** o que entrou, o que ficou de fora e por quê. Permitir ignorar personalizações e pausar aprendizado sem desligar proteções.
5. Validar o envio, inclusive citações, anexos, resumos e resultados de outros agentes. Dados restritos ao computador continuam locais mesmo após resumo. Se o histórico remoto estiver contaminado por informações removidas, usar nova sessão com contexto aprovado.
6. Registrar a execução, as fontes e versões utilizadas, os arquivos produzidos e as ações confirmadas. Propor aprendizados separadamente. Abrir uma fonte diretamente a partir da resposta.

**Controle do aprendizado.** Começar com ações manuais. Depois oferecer modo assistido como padrão sugerido e automático opcional por categoria e escopo. Transformar uma conversa em agente ou skill, comparar duplicatas e revisar alterações. Distinguir fato aprovado, hipótese e ideia descartada. Nenhum modo autoriza novas ferramentas ou publica conteúdo automaticamente.

**Histórico.** Mostrar mudança manual, sugestão aprovada ou automação, horário, origem, diferenças e impacto. Restaurar cria outra versão. Esquecer definitivamente remove o conteúdo recuperável pelo Harness e indica cópias externas ou no chat. Desconectar não garante revogação remota. Reverter uma configuração não desfaz uma publicação.

## 5. Trocar de modelo e trabalhar com vários agentes

Um **agente** define um papel, seus recursos e limites. Um **modelo** executa uma etapa. Uma **conta** fornece acesso. Uma **equipe** reúne agentes e regras de colaboração. O usuário pode trocar de modelo sem trocar de agente, usar o mesmo modelo em vários papéis ou combinar Claude, Codex e Ollama na mesma tarefa.

| Modo | Comportamento |
| --- | --- |
| Conversa direta, padrão | Uma resposta por turno com o seletor atual. Nenhuma chamada auxiliar implícita |
| Passar o trabalho | Trocar o agente responsável ou apenas o modelo por preferência, capacidade, privacidade, disponibilidade ou cota. Preservar objetivo, decisões, pendências e resultados permitidos |
| Comparar | Enviar o mesmo pedido a destinos escolhidos com prévia das diferenças de contexto. Exibir respostas lado a lado. O usuário escolhe uma ou solicita síntese |
| Equipe em sequência | Um agente prepara, outro executa e um terceiro revisa. Cada etapa recebe somente as entradas necessárias |
| Equipe em paralelo | Dividir tarefas independentes e reunir resultados com autoria e divergências. Mostrar entregas parciais se algum agente falhar |

**Configuração.** Em Harness → Equipes, selecionar papéis, coordenador opcional, dependências, saídas esperadas, modelo e conta por papel. Mostrar a configuração efetiva e os destinos antes de iniciar. Salvar como configuração global ou do projeto. Usar uma sequência definida pelo usuário sem exigir outra IA para coordenar. Uma síntese ou coordenação por modelo consome uma chamada adicional visível.

**Execução.** Uma tarefa principal gera etapas com identificador, entradas, dependências, destino, reserva, estado, saída e efeitos. Validar ciclos e limitar chamadas, duração e concorrência. Por padrão, iniciar com uma etapa por vez e habilitar paralelismo explicitamente. Usar a fila existente por conta e grupo. Liberar reservas ao terminar cada chamada, inclusive antes de aguardar outro agente. Limitar a concorrência local para evitar disputar recursos com voz e Ollama.

**Continuidade.** O usuário pode solicitar troca a qualquer momento. Se houver trabalho ativo, oferecer concluir ou interromper antes de mudar a próxima etapa. Em equipe, aplicar à etapa escolhida ou às futuras daquele papel. Não migrar automaticamente outros agentes. Preservar respostas parciais e não trocar de provedor silenciosamente. Mostrar estimativas só quando disponíveis e respeitar a confirmação vinculada ao destino.

**Troca automática por limite de uso (etapa 2).** Configurar uma ordem de reserva no Harness global, ajustável por projeto e papel. Exemplo de ordem autorizada — Claude → Codex → Ollama. Ao detectar cota esgotada antes ou durante uma resposta, selecionar o próximo destino compatível e autorizado sem exigir novo clique. Exibir a troca no chat. Uma seleção estritamente fixa ou uma restrição de privacidade prevalece. Preservar o pedido integral, anexos permitidos, resposta parcial e trabalhos confirmados. Retomar do último ponto verificável. Se nenhum destino comportar a tarefa, pausar com o progresso salvo. As [regras de retomada](harness-especificacao.md) aplicam-se também a equipes.

**Passagem preventiva gerada por IA (etapa 2).** Com a troca automática ativa, o modelo responsável prepara e atualiza um resumo de continuidade nos marcos da tarefa. Ao detectar a margem configurada de cota restante (1% como exemplo inicial), o Harness dispara a atualização final e encaminha o trabalho ao próximo modelo autorizado antes do bloqueio, quando possível. Não depender da última chamada para preservar o progresso. Se faltar cota ou telemetria, usar o último resumo e os eventos salvos localmente. A troca após esgotamento é a contingência.

**Falhas e controle.** No chat, exibir fila, progresso, autor, modelo, fontes e ações por etapa. Permitir pausar, cancelar e repetir somente a etapa necessária. Ao cancelar a tarefa inteira, bloquear novos disparos, cancelar os filhos em execução e descartar eventos tardios. Após reinício, mostrar interrupções sem reenvio automático. Não repetir uma ação de resultado incerto sem reconciliação. Serializar edições do mesmo arquivo ou página e apresentar conflitos antes de gravar.

**Exemplo de software.** Um agente local lê o contrato de API. Após autorização, o Codex propõe uma alteração e o Claude revisa o material compartilhável. Se o código for local, a revisão também precisa ficar local ou ser omitida. A equipe entrega uma resposta com mudanças propostas, testes executados e pendências. Nenhum agente recebe acesso ao repositório só por ter sido escalado.

**Revezamento contínuo.** Por etapa, só o modelo atual produz a mensagem de passagem. O núcleo recebe eventos do conector e aciona o sucessor sob demanda, sem modelo de plantão. O sucessor repete o protocolo enquanto houver trabalho e destinos elegíveis. Uma cota renovada e confirmada permite voltar a um destino anterior em uma passagem futura.

## 6. Implementação incremental

- **Interface.** Em `src/renderer/app.tsx` e `Workspace.tsx`, integrar a árvore de projetos, seletores e detalhes de execução. Dividir editores e painéis em componentes próprios. Manter a ponte Tauri tipada e o [design atual](design-system.md).
- **Núcleo.** Em `src-tauri/src/core.rs`, preservar o caminho comum de texto e voz. Separar a coordenação de tarefas do agendamento de chamadas. Hoje o roteador recebe a conversa como fonte do modelo e da conta. Extrair uma seleção por etapa sem sobrescrever a seleção principal do chat. Resolver permissões novamente no despacho, quando o destinatário for conhecido.
- **Adaptadores.** Declarar por conexão e modelo o suporte a texto, visão, arquivos, ferramentas, continuidade, streaming e cancelamento. Distinguir capacidades nativas do provedor de ações controladas pelo IAMaster. Validar em contas reais antes de oferecer cada combinação. Prever execução textual quando o modelo não souber chamar ferramentas.
- **Persistência.** Adicionar projetos e vínculo opcional das conversas, árvore de pastas e páginas, versões, referências de mídia, itens do Harness, propostas, eventos, equipes, tarefas, etapas e registros de efeitos. Vincular execuções às etapas sem depender da exclusão em cascata do chat para remover itens independentes. Ajustar a coleta de mídia para considerar referências de assets. Não armazenar segredos no histórico.
- **Migração.** Fazer backup consistente, validar versão e migrar em transação. Preservar IDs, sessões, rascunhos, contas, temas e mídia. Chats existentes permanecem avulsos. Não indexar nem aprender com históricos anteriores sem seleção. Testar restauração em cópia isolada com a versão anterior e preservar os dados novos antes de qualquer retorno.
- **Extensões.** Adotar importação revisável de Agent Skills e adaptadores MCP ou CLI com entradas, saídas, limites e efeitos declarados. Avaliar primeiro Unity, GitHub e ferramentas de teste. Roblox, Godot, Unreal e outros alvos seguem o mesmo contrato. O [catálogo técnico](harness-especificacao.md) diferencia recursos oficiais e comunitários. Nenhum servidor ou script é instalado automaticamente.

## 7. Ordem de entrega e critérios de conclusão

| Etapa | Entrega utilizável | Teste decisivo |
| --- | --- | --- |
| 0. Compatibilidade | Inventário de modelos, conectores, migrações e testes atuais. Protótipo de duas chamadas simuladas em contas distintas | Medir comportamento do chat atual e provar que as seleções de cada etapa permanecem independentes |
| 1. Organização | Projetos, recentes, pastas, catálogo, páginas, dois níveis de Harness, controle manual, histórico e exclusão | Migrar uma cópia, reiniciar e restaurar. Personalizar um padrão em um projeto sem afetar outro |
| 2. Continuidade | Chat de texto e voz com agente individual, troca manual e automática por cota, RAG textual, skills locais, assets e páginas vinculadas | Simular limite no meio de um pedido longo. Conferir retomada automática com destino autorizado, pausa sem alternativa, isolamento de dados e ausência de ações repetidas |
| 3. Colaboração inicial | Comparação entre modelos, passagem entre agentes, equipes sequenciais e aprendizado assistido. Busca semântica opcional | Dois agentes usam modelos distintos e também uma conta compartilhada em fila. Rejeitar proposta sem mudar o contexto. Testar sem embeddings |
| 4. Execução e ferramentas | Equipes paralelas, síntese, controle de conflitos, MCP e CLI com adaptadores simulados e primeiro piloto escolhido | Testar cancelamento parcial, permissão revogada, falha de ferramenta e edição concorrente. Nenhuma publicação real durante testes |
| 5. Automação opcional | Aprendizado automático delimitado, pausa, auditoria e reversão em lote | Confirmar que aprendizado não amplia permissões nem ressuscita fatos esquecidos. Validar desempenho e atualização Windows |

Cada etapa deve manter o chat simples funcional. Executar verificação de tipos, testes do núcleo e interface, build e roteiro guiado em dados isolados. Identificar separadamente resultados simulados, contas reais, testes manuais e pendências. A aprovação de uma etapa não encerra automaticamente pendências do produto anterior.

**Cenários de ponta a ponta.** Livro com continuidade de personagem, software com revisão de API, jogo com assets de diferentes chats e diagnóstico de engine. Para vídeo, pesquisa e serviços, validar com dados simulados referências a arquivos grandes, fontes citáveis e ações externas que não podem ser duplicadas. Não há compromisso de construir editores de vídeo ou serviços específicos nesta evolução.

## 8. Projetos pesquisados e decisões

### Revezamento automático

| Projeto | O que a documentação descreve | Limite para o IAMaster |
| --- | --- | --- |
| [Agent Baton](https://github.com/codeprakhar25/agent-baton) | Prepara a passagem por percentual de uso configurável, com 95% consumidos como referência | A retomada pelo sucessor é manual |
| [Baton](https://github.com/Myst1C13/Baton) | Transfere uma tarefa entre Claude Code e Codex CLI com evidências de arquivos, comandos e testes | Limita as transferências automáticas. Pressão de contexto e cota de assinatura são sinais diferentes |
| [Looptender](https://github.com/looptender/looptender) | Ao receber o limite do provedor, espera a renovação ou verifica a próxima opção da lista | A verificação pode consumir uma chamada real. Priorizar os eventos dos conectores existentes |
| [Ralph](https://github.com/snarktank/ralph) | Mantém progresso fora do modelo e inicia novas sessões até concluir as tarefas ou atingir o máximo de iterações | O ciclo por si só não prevê a cota restante |

Combinar os padrões no núcleo Rust. Persistir progresso a cada etapa, antecipar a passagem quando possível e despertar apenas o sucessor escolhido. Usar um identificador de progresso para detectar passagens repetidas sem avanço. Se todos os destinos elegíveis falharem no mesmo ponto, pausar com diagnóstico. Validar com eventos de cota simulados antes de gastar cota real. As referências foram avaliadas pela documentação, sem testes de instalação.

### Organização e agentes

| Referência | O que aproveitar no IAMaster |
| --- | --- |
| [Open WebUI](https://docs.openwebui.com/features/folders/) e [AnythingLLM](https://docs.anythingllm.com/chatting-with-documents/introduction) | Padrões herdados por conversas e distinção entre anexo pontual e conhecimento consultável em todo o projeto |
| [OpenClaw](https://docs.openclaw.ai/web/control-ui/feature-reference), [Hermes](https://hermes-agent.nousresearch.com/) e [Dust](https://docs.dust.tt/changelog/introducing-sidekick-your-ai-assistant-for-building-better-agents) | Gestão por agente, aprendizado entre sessões e conversão de conversa em configuração revisável |
| [Letta](https://docs.letta.com/configuration/memory) e [Mem0](https://docs.mem0.ai/core-concepts/how-it-works) | Inspeção de memória, rastreamento de versões e busca seletiva antes da resposta |
| [LibreChat](https://www.librechat.ai/changelog/config_v1.2.3) e [OpenAI Agents SDK](https://openai.github.io/openai-agents-python/) | Encadear especialistas e distinguir delegar uma subtarefa de transferir a condução do chat |
| [Dify](https://docs.dify.ai/en/cloud/use-dify/build/orchestrate-node) | Isolar entradas de ramos paralelos e reunir os resultados em uma etapa posterior |
| [Agent Skills](https://agentskills.io/home) e [MCP](https://modelcontextprotocol.io/specification/2025-11-25/server/tools) | Separar procedimentos reutilizáveis de ferramentas executáveis e revisar permissões |

São referências de desenho. A adoção de SDKs, servidores ou APIs comerciais depende de compatibilidade comprovada com os conectores atuais. As escolhas de sequência, execução paralela opcional e início com busca textual são recomendações de implementação.
