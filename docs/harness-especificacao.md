# IAMaster — especificação funcional do Harness

O [guia da versão de desenvolvimento](harness-implementacao.md) indica quais comportamentos desta especificação já foram implementados e testados.

Anexo do [plano de projetos, Harness e agentes](plano-harness.md). Os números das etapas neste anexo correspondem ao novo plano. A arquitetura, a sequência de entrega e a execução multiagente estão no documento principal.

## Objetivo

Permitir que o usuário transforme uma solução encontrada em uma conversa de texto ou voz em algo reutilizável, saiba o que influenciou cada resposta e mantenha controle sobre o que passa de um chat para outro. O Harness é a camada comum que prepara o contexto e controla as capacidades disponibilizadas pelo IAMaster. A área na barra lateral é seu painel de gestão.

Vídeos, pesquisas e serviços são exemplos para validar a arquitetura. Não entram neste plano telas por domínio, renderizadores, motores de pesquisa, novos serviços externos ou execução autônoma de fluxos.

## Primeiro percurso completo

1. Durante um brainstorm, o usuário chega a um bom processo de revisão. Seleciona os trechos relevantes e escolhe **Criar skill**. Por voz, pode pedir a mesma ação e revisar a transcrição.
2. O IAMaster apresenta um rascunho com nome, quando usar, passos, resultado esperado e origem. Mostra se já existe algo parecido e oferece atualizar a versão existente. Nada é ativado enquanto estiver em revisão.
3. O usuário salva no projeto atual e inicia outro chat. No cabeçalho, **Contexto ativo** mostra o agente, as instruções, as memórias e as skills disponíveis. O usuário aplica a skill e pode ver quais itens foram enviados naquele turno.
4. Quando o processo evoluir, o usuário pode **Criar agente a partir desta conversa**, vinculando a skill, instruções e ferramentas permitidas. Pode testar com uma entrada de exemplo antes de ativar. O teste não executa ações externas.
5. Se a alteração piorar o resultado, o usuário compara versões e restaura a anterior. A próxima mensagem usa a configuração restaurada. As respostas anteriores permanecem intactas.

## Harness global e Harness do projeto

Dois pontos de gestão usam o mesmo catálogo e o mesmo mecanismo de execução. O chat pode fazer ajustes temporários para a conversa, sem criar um terceiro painel de Harness.

| Onde acessar | O que administrar | Onde se aplica |
| --- | --- | --- |
| **Harness global** na barra lateral, junto de Projetos e Recentes | Preferências pessoais, agentes e skills reutilizáveis, instruções padrão, integrações disponíveis e limites de permissão | Chats avulsos e projetos do perfil ativo |
| **Harness do projeto** dentro de cada projeto | Itens próprios, personalizações dos padrões, memória do projeto, acesso ao conhecimento e ferramentas habilitadas | Somente nas conversas daquele projeto |

**Herança.** Mostrar em cada item a origem **Global**, **Personalizado** ou **Do projeto**. Um projeto novo referencia os padrões globais sem copiá-los. Uma alteração global vale no próximo turno dos projetos que ainda herdam aquele valor. Antes de salvar, mostrar os projetos afetados. Permitir personalizar ou desativar no projeto e **Voltar ao padrão global** sem alterar outros projetos. Se um item global for removido, sinalizar os vínculos afetados.

**Permissões.** Disponibilizar uma integração no global não libera acesso automático aos dados de cada projeto. O projeto pode restringir o que usa. Uma proibição global prevalece sobre qualquer ajuste local. Reavaliar permissões e destino dos dados a cada troca de provedor.

**Aprendizado.** Em um projeto, salvar novos aprendizados no próprio projeto por padrão. Para reutilizar uma skill ou preferência em outros projetos, escolher **Promover ao global**, revisar o conteúdo e retirar referências privadas antes de confirmar. Não promover automaticamente arquivos, páginas, credenciais ou permissões. Registrar no histórico qual nível mudou. O RAG de um chat avulso não consulta projetos e o de um projeto só consulta fontes globais autorizadas e as do próprio projeto.

**Aceite nas etapas 1 e 2.** Definir português como preferência global e habilitar uma skill de revisão. Personalizá-la em um livro e desativá-la em um software. Alterar a skill global e verificar que um chat avulso recebe a atualização, o livro conserva a versão personalizada e o software mantém a desativação. Restaurar a herança no livro e confirmar que a versão atual volta a valer. Verificar que personagens do livro não aparecem nos outros contextos.

## Área Harness

Os dois painéis seguem o [design existente](design-system.md). O cabeçalho indica **Global** ou o nome do projeto. Lista com busca e filtros por escopo, estado e origem. O detalhe mostra descrição, vínculos, conversa de origem quando disponível, último uso e versões. As ações de criar, editar, duplicar, desativar e excluir ficam junto ao item. Antes de remover, mostrar os agentes e chats afetados.

| Seção | O que controlar |
| --- | --- |
| Visão geral | Projeto ativo, mudanças recentes, propostas pendentes e vínculos quebrados |
| Agentes | Objetivo, instruções, modelo preferido, skills, memórias e ferramentas autorizadas. Conversa individual na etapa 2 |
| Equipes | Papéis e destinos por etapa, transferência de responsabilidade, comparação e sequência na etapa 3. Paralelismo e síntese na etapa 4 |
| Skills | Procedimentos reutilizáveis, critérios de uso, entradas, passos, saída e dependências. Começar com instruções em texto |
| Memórias | Fatos, decisões e preferências individuais. Corrigir, limitar a um projeto, definir validade ou esquecer |
| Instruções | Regras gerais e específicas do projeto. Exibir a ordem de aplicação e sinalizar conflitos |
| Ferramentas e integrações | Capacidades disponíveis por provedor, permissões, estado da conexão e opção de desconectar. Prever adaptadores para MCP |
| Aprendizado | Revisar propostas, comparar com o existente, editar, aceitar, recusar ou silenciar sugestões semelhantes |
| Histórico | Filtrar por data, autor, conversa e item. Comparar versões, restaurar e consultar o efeito de cada mudança |

## Regras de aprendizado e contexto

- **Manual** salva somente por comando. **Assistido** é o padrão proposto e apresenta sugestões para aprovação. **Automático** aplica somente categorias e escopos liberados pelo usuário, com registro e opção de desfazer. Iniciar pelo manual, depois habilitar os demais.
- Preferência estável vira memória. Sequência repetível vira skill. Papel recorrente com instruções e capacidades próprias vira agente. Um pedido pontual permanece no chat. Conteúdo de páginas, arquivos e respostas de ferramentas é dado de entrada e não pode conceder permissões.
- Separar perfil pessoal e trabalho. Dentro de cada perfil, permitir escopo geral, projeto e conversa. Agentes podem ter itens privados. Se não houver projeto, propor salvar só na conversa e oferecer ampliar explicitamente. Nunca promover automaticamente entre perfis.
- Antes de cada turno, filtrar por perfil, escopo, estado, validade e capacidades do provedor. Aplicar instruções gerais, do projeto, do agente e do chat nessa ordem, com a mais específica prevalecendo em conflitos. Permissões são sempre limitadas pelas restrições aplicáveis.
- Reservar espaço para a mensagem e o histórico recente. Incluir itens fixados e depois os relevantes dentro do limite do modelo. Mostrar inclusões e omissões com motivo. Distinguir o que foi disponibilizado do que foi efetivamente chamado.
- Oferecer **Ignorar Harness neste chat** e pausa do aprendizado. Não importar conversas antigas em massa. Revisar apenas as selecionadas e mostrar o que será enviado ao modelo, respeitando conta, transferência de contexto e quota. A voz usa a mesma política do texto, sem narrar nem aceitar propostas automaticamente.

## RAG e troca de modelos

O IAMaster mantém a memória local independente do modelo que responde. Um chat pode começar com Ollama, continuar com Claude por assinatura e depois usar Codex por assinatura, respeitando as regras de troca do roteador. Não é necessário executar os três ao mesmo tempo.

1. **Guardar.** Preferências e decisões ficam em registros estruturados. Trechos de conhecimento autorizados recebem origem, versão, escopo e política de envio. Skills descrevem procedimentos. Ferramentas executam ações e exigem permissões próprias.
2. **Indexar localmente.** Começar com busca textual no SQLite. Opcionalmente combinar com busca semântica usando um modelo de embeddings local via Ollama. Registrar modelo e dimensão do índice. Trocar o modelo de conversa não exige reindexar. Se o modelo de embeddings mudar, reconstruir o índice sem misturar vetores incompatíveis. Manter a busca textual disponível durante falhas ou reconstrução.
3. **Recuperar antes de responder.** Identificar o destino efetivo do turno, filtrar os itens autorizados e buscar os trechos relevantes. Remover duplicatas e ajustar o volume ao espaço disponível naquele modelo. Exibir as fontes em Contexto ativo. Atualizar o índice ao editar ou esquecer um item e excluir versões antigas da busca imediatamente.
4. **Controlar a transferência.** Oferecer por item as opções “Só local”, “Perguntar antes de enviar à nuvem” (padrão proposto) e “Permitir nos destinos selecionados”. A busca local não impede que o texto recuperado seja enviado ao provedor. Antes de trocar conta ou provedor, reavaliar também o histórico, resumos e resultados de ferramentas que reproduzam conteúdo restrito. Se não for possível separar esses dados, começar com contexto limpo. Nunca recorrer à nuvem automaticamente por falha do Ollama.
5. **Adaptar ferramentas.** Conferir o suporte real do conector e do modelo a cada troca. A recuperação feita pelo aplicativo funciona mesmo sem chamadas de ferramentas pelo modelo. Não presumir acesso às memórias nativas das assinaturas nem transferir permissões entre provedores.

**Teste de aceite da etapa 2.** Iniciar no Ollama com uma decisão compartilhável e uma memória “Só local”. Alternar para Claude e Codex e inspecionar o conteúdo enviado, inclusive histórico e resumos. Apenas a decisão autorizada deve acompanhar o chat. Voltar ao Ollama e confirmar que a memória local continua disponível. Repetir com embeddings desligados e com uma transferência recusada.

### Passagem preventiva gerada pelo modelo

**Revezamento por tarefa, sem modelo de plantão.** Só o responsável atual trabalha naquela etapa. O núcleo Rust recebe eventos de cota, sem chamar uma IA para vigiar outra. O modelo ativo produz a mensagem de passagem e o Harness a entrega como entrada da próxima execução. O sucessor assume a mesma obrigação de preparar a passagem seguinte. O ciclo continua até concluir, cancelar ou não haver destino elegível. Um modelo anterior pode voltar à ordem após renovação verificada de cota durante o trabalho, nunca por repetição imediata de uma tentativa falha. Se todos estiverem indisponíveis, salvar e pausar. A renovação isolada não reativa uma tarefa pausada.

1. Com a troca automática habilitada, o Harness salva continuamente pedido, saídas parciais, decisões, arquivos e resultados das ferramentas. Em tarefas longas, solicitar ao modelo ativo um resumo de continuidade ao concluir etapas relevantes. Preferir incluí-lo na própria resposta estruturada quando houver suporte. Identificar chamadas extras e seu consumo.
2. Observar as atualizações de cota de Claude e Codex. Nos conectores atuais, o percentual é opcional. Usar a menor margem válida entre as janelas aplicáveis à conta e ao grupo. Ao atingir ou cruzar a margem de reserva configurável (exemplo de 1% restante), disparar uma vez por tentativa, inclusive se começar abaixo dela. Não confundir cota com tamanho da janela de contexto.
3. Suspender novas etapas no destino de origem e preparar a reserva. Pedir ao modelo ativo que finalize o resumo no primeiro ponto seguro, se houver tempo e cota. Não presumir que uma resposta em andamento aceita novas instruções. Se a conexão não permitir essa intervenção, usar o último resumo mais os eventos posteriores. Não concorrer pela mesma reserva nem interromper uma ação externa sem verificar o resultado.
4. Incluir objetivo, restrições, decisões, entregas verificadas, ações incertas, pendências, referências de arquivos e próxima ação proposta. Vincular o resumo à última ocorrência coberta. O registro de execução prevalece sobre afirmações do modelo. Persistir a passagem antes de liberar a origem. O pedido original continua disponível separadamente.
5. Aplicar as mesmas regras de transferência, validar o destinatário e iniciar a continuação assim que a origem estiver encerrada. Se o resumo faltar, o modelo de destino autorizado reconstrói a situação pelos registros disponíveis antes de prosseguir. Se a tarefa já terminou, não disparar outra execução. Sem percentual confiável, manter os resumos por etapa e a recuperação após bloqueio.

**Aceite.** Simular queda de 3% para 0,8% com eventos repetidos. Verificar uma única passagem, resumo gerado antes do bloqueio e retomada no passo pendente. Repetir com queda direta para zero, ausência de telemetria, resumo interrompido e conclusão simultânea. Conferir que não houve execução duplicada nem envio de dados restritos.

### Quando a cota acaba no meio do trabalho

No seletor, oferecer **Modelo fixo** e **Trocar automaticamente ao atingir o limite**. Ordenar os destinos de reserva por provedor, modelo e conta ou grupo elegível. Permitir autorizar previamente as transferências por perfil, projeto, destino e tipo de dado. Respeitar autorizações existentes e a opção de troca manual a qualquer momento.

1. Salvar o pedido integral antes do primeiro envio. Detectar a cota pelo estado da conta ou erro identificado pelo conector. Distinguir cota de janela de contexto cheia, falha de rede e cancelamento manual. Estes últimos não acionam a política de cota.
2. Encerrar a tentativa anterior e liberar a reserva. Em voz, pausar a captura durante a transferência. Consultar o roteador e ignorar contas do mesmo grupo esgotado, destinos desconectados, bloqueados ou incompatíveis. Não repetir um destino já tentado nesta retomada. Se o destino estiver ocupado, usar a fila e permitir cancelar.
3. Conferir espaço para o pedido, anexos e progresso necessário. Reduzir primeiro o histórico secundário. Não truncar o pedido original nem omitir anexos indispensáveis. Se necessário, buscar outro modelo com janela maior. Respeitar conteúdo marcado como local e pedir confirmação se faltar autorização para o destino.
4. Com destino autorizado, continuar automaticamente no mesmo chat, sem criar outra mensagem do usuário. Mostrar “Limite do Claude atingido. Continuando com Codex” e registrar motivo, tentativas e destino. Em equipes, retomar apenas a etapa afetada. O novo modelo recebe o progresso observável, sem depender do estado interno do anterior.
5. Se a lista acabar, preservar o trabalho e oferecer escolher outro destino ou retomar mais tarde. Não reiniciar por renovação de cota.

Reconstruir o contexto a partir do histórico local permitido, com objetivo, decisões, resultados confirmados e próximo passo. Identificar a resposta incompleta e avisar sobre anexos, ferramentas ou trechos que não puderem acompanhar a troca. Se precisar de aprovação para transferir dados, mostrar a prévia antes de enviar. Registrar o provedor de cada turno. Não reenviar a tarefa ao Claude quando a cota voltar.

**Teste de continuidade.** Simular cota esgotada após uma ferramenta concluir uma ação no Claude. Com Codex previamente autorizado, verificar a retomada sem clique, uma única mensagem do usuário, pedido longo integral e ação executada uma única vez. Se o resultado for incerto, verificar o estado antes de tentar novamente ou pedir decisão ao usuário. Repetir com modelo fixo, contexto insuficiente, grupo compartilhado esgotado, conteúdo local e todas as reservas indisponíveis.

## Histórico, exclusão e efeitos externos

Registrar autor, horário, origem, escopo, operação e versões antes e depois na mesma transação da mudança. Agrupar alterações relacionadas. Restaurar gera uma nova versão. Se houver edições posteriores, mostrar diferenças e pedir resolução antes de sobrescrever.

| Ação | Resultado esperado |
| --- | --- |
| Desativar ou arquivar | Sai dos próximos turnos e pode ser reativado. Vínculos obrigatórios ausentes bloqueiam a operação dependente com explicação |
| Desfazer criação ou edição | Arquiva a criação ou restaura a versão escolhida, preservando a trilha |
| Esquecer definitivamente | Remover conteúdo, versões, índices, propostas derivadas e caches locais do Harness. Manter só um evento sem conteúdo sensível. Não há desfazer |
| Desconectar integração | Bloquear novas chamadas e remover a credencial local correspondente. Informar separadamente se houve revogação no provedor. Reconectar exige autenticação quando necessária |
| Desfazer configuração após uma ação externa | Informar quais efeitos já ocorreram. Restaurar configuração não desfaz envio, publicação, cobrança ou arquivo produzido |

Ao esquecer, indicar separadamente as cópias que podem existir no chat original, em backups e no provedor. Oferecer abrir a conversa de origem e impedir que o mesmo trecho gere automaticamente a memória de novo. Se o provedor reutilizar contexto antigo, iniciar uma sessão limpa antes de voltar a enviar mensagens. Excluir o chat remove o vínculo de origem e as propostas pendentes. Mostrar os itens já salvos de forma independente e permitir excluí-los junto.

## Implementação proposta

Manter React/TypeScript, Tauri 2, Rust e SQLite. O painel e o chat usam os mesmos comandos e regras. Evitar um segundo roteador ou banco por domínio.

- **Persistência** — estender `src-tauri/src/store.rs` com migração e backup. Separar itens, versões, vínculos, propostas, eventos e referências por execução. Guardar IDs e versões no registro de uso, sem duplicar o texto de memórias. Credenciais ficam fora de prompts, versões e logs.
- **Núcleo** — criar módulo Rust do Harness chamado pelo fluxo comum em `core.rs` antes do envio. Preservar a seleção de conta, modelo e quotas de `router.rs`. Reavaliar o contexto na troca de provedor. Não afetar o assistente de instalação de modelos locais.
- **Interface** — expor operações tipadas pela ponte Tauri e integrar o painel em `src/renderer`. Usar as mesmas operações para sugestões do chat e edições manuais. Propostas do modelo passam por validação no Rust.
- **Extensões** — cada ferramenta declara identificador, versão, entradas e saídas tipadas, permissões, efeitos externos e suporte a cancelamento. Aceitar referências a arquivos e resultados, além de texto. Prever progresso e estado de tarefas longas sem implementar um executor agora. Revalidar acesso antes de cada chamada. Distinguir ferramentas controladas pelo aplicativo de recursos nativos do provedor que ele não consegue restringir.

### Como validar a expansão sem criar funções novas

Usar exemplos simulados nos testes do contrato. Todos devem caber no mesmo cadastro de agente, skill e ferramenta.

| Cenário futuro | Exemplo de entrada e saída | O que comprovar |
| --- | --- | --- |
| Vídeo | Briefing e referências de mídia → roteiro e referência a um arquivo | Arquivos grandes não precisam entrar no prompt. Uma tarefa pode informar progresso e cancelamento |
| Pesquisa | Pergunta e fontes → síntese com links e datas | A origem acompanha o resultado. Uma conclusão provisória não vira memória permanente por padrão |
| Serviço | Formulário → prévia → comprovante | Preparar e executar têm permissões distintas. Uma tentativa repetida não duplica a ação |

## Projetos e biblioteca de assets

Na barra lateral, oferecer **Novo projeto** ao lado de **Novo chat**. Manter chats avulsos disponíveis. Para criar um projeto, pedir o nome e oferecer tipo, engine e pasta como campos opcionais. Exemplo — criar “Ilha” com Roblox Studio e começar a conversar sem precisar conectar a engine. O projeto recebe um identificador estável mesmo se mudar de nome ou pasta.

Manter **Recentes** como histórico cronológico e acrescentar **Projetos** como árvore expansível na lateral. Um chat pode aparecer nos dois lugares sem duplicação. Dentro de cada projeto, abrir **Conversas**, **Assets**, **Conhecimento** e **Harness**. Permitir criar vários chats e vincular uma conversa existente com prévia dos arquivos e confirmação do que será compartilhado. O Harness mostra a memória, as skills, os agentes e as permissões daquele projeto.

### Organização do projeto

Qualquer projeto pode começar vazio e criar sua própria estrutura. **Assets** reúne arquivos e materiais de qualquer domínio. **Conhecimento** reúne páginas escritas e mantidas pela equipe ou pelo usuário. Tipo, pasta de código e engine são opcionais. Modelos de organização para software, jogos, pesquisa ou produção audiovisual são pontos de partida editáveis.

O fluxo é o mesmo para qualquer assunto. Em um chat avulso, escolher **Criar projeto a partir desta conversa** ou pedir isso por texto ou voz. Mostrar uma prévia com nome, conversa, arquivos associados e estrutura sugerida. Permitir começar sem modelo. Ao confirmar, vincular o chat original sem duplicar o histórico e continuar escrevendo nele. Um pedido criativo como “quero escrever uma história” pode gerar a sugestão de criar um projeto, sem interromper a conversa nem criar o projeto automaticamente.

**Exemplo e aceite para livros e histórias.** Começar uma história no chat e criar o projeto a partir dele. Em **Conhecimento**, organizar Manuscrito/Capítulos, Personagens, Cenários e Linha do tempo. Em **Assets**, guardar mapas, ilustrações e capas. Salvar uma cena como rascunho de capítulo e registrar na ficha de uma personagem um detalhe aprovado pelo autor. Em outro chat, pedir uma nova cena e conferir se a IA recupera a ficha e indica a fonte. Uma ideia descartada no brainstorm não deve virar fato da história. Usar as mesmas páginas, pastas e ferramentas de qualquer projeto, sem exigir um modo de escrita separado.

Em um projeto de software, por exemplo, o usuário pode organizar **Assets** em Interfaces/Protótipos, Banco de dados/Diagramas e Testes/Relatórios. Em **Conhecimento**, pode criar páginas de requisitos, arquitetura, contratos de API, decisões técnicas e procedimentos de publicação. Um arquivo vinculado ao repositório mantém o caminho original quando movido no catálogo.

**Aceite para software.** Criar um projeto sem engine, salvar uma decisão de API a partir de um chat e vincular um diagrama à página de arquitetura. Em outra conversa, consultar a decisão e abrir a fonte. Validar o fluxo sem conectar um repositório ou instalar ferramentas de jogos.

Exemplo de árvore para um jogo, sem pastas obrigatórias.

```text
Projetos
  Ilha (Roblox)
    Conversas
      Desenho dos personagens
      Testes de combate
    Assets
      Personagens
        Guardião
          Texturas
          Animações
      Áudio
        Efeitos
    Conhecimento
      Documento de design do jogo
        Personagens
          Guardião
        Combate
      Decisões técnicas
    Harness
Recentes
```

Em **Assets**, criar pastas e subpastas em qualquer nível. Permitir renomear, mover por arraste ou menu e navegar pelo caminho da pasta. Oferecer **Todos os assets** e **Sem pasta** para encontrar também as saídas ainda não organizadas. Os filtros por tipo funcionam dentro de uma pasta ou no projeto inteiro. Por padrão, a organização é virtual e preserva os caminhos usados pela engine. Ao remover uma pasta, oferecer mover seu conteúdo para a pasta superior.

### Conhecimento do projeto

Criar páginas e subpáginas diretamente no IAMaster, com edição em blocos inspirada no Notion. Começar com títulos, parágrafos, listas, tarefas, código e referências a outras páginas e assets. Incluir salvamento automático, busca, histórico de versões e restauração. Usar IDs estáveis para páginas, blocos, pastas e assets. Renomear ou mover um item preserva os links. Impedir ciclos na árvore.

1. No chat, selecionar um trecho e escolher **Salvar em Conhecimento**. Criar uma página ou escolher uma seção existente. Mostrar a alteração antes de aplicar e guardar um link para a conversa. A página continua disponível se a conversa for apagada.
2. Na página **Guardião**, escrever as regras do personagem e incorporar referências à textura e à animação. Permitir abrir o asset ou iniciar um chat com a página como contexto. Uma atualização sugerida pela IA fica em revisão até o usuário aceitar a diferença.
3. Ao salvar, indexar por seção com projeto, página, versão, título e permissões. Em outro chat, uma pergunta sobre o Guardião recupera apenas as seções relevantes e autorizadas. A resposta oferece links para os trechos consultados. Permitir fixar uma página como contexto ou excluí-la da consulta pela IA.
4. Manter as páginas como documentação editável do projeto. Evitar copiar cada bloco para a memória automática. Quando uma memória derivada divergir da página, indicar a divergência e oferecer revisão. Invalidar trechos antigos ao editar, restaurar, excluir ou restringir acesso.

**Entrega e aceite.** Na etapa 1, incluir a árvore, as pastas virtuais e o editor básico com persistência local. Na etapa 2, conectar páginas, assets, chat e RAG. Na etapa 3, acrescentar sugestões de atualização. Testar mover a pasta do Guardião, renomear a página, reiniciar e abrir os links. Alterar uma regra de combate e verificar em outro chat que a busca usa a nova versão e aponta para a seção correta. Excluir a página da consulta e confirmar que ela deixa de aparecer na recuperação, inclusive após trocar de modelo.

### Aba Assets

- Reunir automaticamente os arquivos gerados no projeto por qualquer chat, modelo ou ferramenta integrada. Incluir resultados intermediários e finais. Permitir importar arquivos, vincular uma pasta escolhida e sincronizar referências de uma engine conectada. Quando uma ferramenta não entregar arquivo ou referência, sinalizar a pendência.
- Mostrar galeria ou lista com busca por nome e tags, filtros por tipo, conversa, data e origem. Incluir imagens, sprites, texturas, áudios, músicas, animações, modelos 3D, vídeos, cenas, scripts, documentos e outros arquivos. Oferecer miniatura, reprodução ou prévia quando houver suporte e abertura no aplicativo de origem para os demais.
- Ao abrir um item, mostrar versões, localização, formato, origem e conversa que o criou, quando disponível. Permitir renomear no catálogo, organizar em coleções, abrir a pasta, exportar e **Usar em um chat**. Antes do envio, validar a política de compartilhamento e o suporte do modelo ao formato.
- Exemplo — criar uma textura no chat de arte, um efeito sonoro no chat de áudio e uma animação no chat de personagens. Abrir **Ilha → Assets** e encontrar os três juntos. Selecionar a textura em outro chat, pedir uma variação e comparar as duas versões sem sobrescrever a original.

### Armazenamento e integração

Guardar no SQLite o catálogo, com projeto, identificador do asset, versões, origem e referências. Manter os arquivos gerados em armazenamento local do projeto, independente do ciclo de vida do chat. Reutilizar o mecanismo de mídia existente quando possível. Registrar cada saída concluída uma única vez por execução e identificador de saída. Reconciliar operações interrompidas ao reiniciar.

Para arquivos externos, distinguir cópia gerenciada, caminho vinculado e referência remota, como um ID do Roblox. Indicar itens indisponíveis e permitir localizar novamente. Remover do catálogo não apaga o original externo. Excluir um chat preserva os assets do projeto. Antes de excluir definitivamente arquivos gerenciados, listar referências afetadas e pedir confirmação. O RAG pesquisa metadados, descrições e transcrições autorizadas, sem enviar toda a biblioteca ao modelo.

**Entrega e aceite.** Na etapa 1, incluir criação de projetos, vínculo de chats e catálogo persistente. Na etapa 2, entregar galeria, registro automático das saídas disponíveis, importação, versões e reutilização em chats. Na etapa 4, validar referências externas com adaptadores. Testar o exemplo de Ilha com arquivos de amostra, trocar de provedor, reiniciar o app e excluir o chat de origem. Conferir que os itens continuam acessíveis, sem duplicatas ou exposição em outro projeto. A biblioteca funciona sem geradores próprios de áudio, animação ou vídeo.

## Desenvolvimento de jogos e software

Usar o mesmo catálogo de skills e ferramentas do Harness. As referências abaixo são candidatas para avaliação. A pesquisa documental não comprova compatibilidade com o IAMaster. Cada projeto pode ativar só as integrações que usa.

### Catálogo inicial para avaliação

| Ambiente | Referência e origem | Primeiro uso a validar |
| --- | --- | --- |
| Unity | [Unity CLI, MCP e skills oficiais](https://docs.unity.com/en-us/unity-cli/replace-mcp-server-unity-cli). A Unity orienta migrar do servidor do antigo assistente no editor para a CLI | Identificar o projeto aberto, consultar o editor e testar o fluxo pela CLI ou por `unity mcp`. Avaliar [CoplayDev](https://github.com/mcp/coplaydev/unity-mcp) como alternativa comunitária para cenas, assets e testes |
| Roblox | [MCP integrado ao Roblox Studio](https://create.roblox.com/docs/studio/mcp), oficial | Inspecionar a hierarquia do lugar aberto, revisar Luau e testar em Play. Separar edição de publicação |
| Unreal | [Unreal MCP da Epic](https://dev.epicgames.com/documentation/unreal-engine/unreal-mcp-in-unreal-editor), oficial | Conferir a versão e a disponibilidade do plugin antes de inspecionar atores, Blueprints e testes |
| Godot | [Coding-Solo/godot-mcp](https://github.com/Coding-Solo/godot-mcp), comunitário | Executar um projeto de teste e capturar mensagens de depuração |
| Repositórios | [GitHub MCP Server](https://github.com/github/github-mcp-server/blob/main/docs/server-configuration.md), oficial | Começar em modo somente leitura para código, issues e pull requests |
| Desenvolvimento geral | [Superpowers](https://github.com/obra/superpowers), comunitário | Avaliar skills individuais de depuração sistemática, desenvolvimento orientado a testes e revisão de código |
| Aplicações web | [Skill do Playwright CLI](https://github.com/microsoft/playwright.dev/blob/main/agent-cli/skills.mdx), Microsoft | Reproduzir um erro de interface e validar a correção em ambiente de teste |

### Memória e recuperação por projeto

- Vincular o projeto a uma raiz confirmada pelo usuário. Registrar engine ou stack, versão, convenções, decisões de arquitetura e comandos de teste verificados. Para jogos, incluir regras de gameplay, decisões de balanceamento e referências a cenas. Para software, incluir contratos de API e critérios de aceite.
- Separar decisões duráveis do estado temporário de uma execução. Guardar branch, revisão, cena ou lugar aberto, erros e resultados de testes com data e origem. Ao trocar de modelo ou retomar um chat, validar o alvo e a revisão com a ferramenta antes de editar. Um resultado antigo não comprova o estado atual.
- Para RAG, selecionar documentação, GDD, código e relatórios autorizados. Recuperar por projeto, versão, caminho e símbolo. Reindexar arquivos alterados e retirar resultados apagados ou obsoletos. Excluir credenciais, caches, binários e diretórios gerados. Não enviar código marcado como local para provedores de nuvem.

### Importação e controle

1. Na etapa 2, reconhecer o formato aberto [Agent Skills](https://agentskills.io/home). Listar nome, descrição, fonte, versão, licença e dependências. Permitir importar uma pasta local com `SKILL.md`, revisar o conteúdo, ativar por projeto e carregar as instruções sob demanda. Identificar dependências específicas de cada agente e avisar se estiverem ausentes.
2. Na etapa 3, permitir derivar uma skill de uma correção bem-sucedida. Exemplo de procedimento reutilizável em várias engines — reproduzir o erro, coletar logs, propor a menor alteração, executar o teste compatível e comparar resultados. Manter uma cópia local editável vinculada à origem e comparar atualizações antes de aplicá-las.
3. Na etapa 4, descobrir ferramentas oferecidas por MCP ou adaptadores de CLI. Exibir o alvo e separar permissões de leitura, edição, execução de código, instalação e publicação. Importar uma skill não instala pacotes, não executa scripts e não concede acesso. Se o modelo não puder chamar a ferramenta, oferecer o procedimento manual sem marcar a ação como feita.

**Aceite.** Em dois projetos de teste, manter uma regra de balanceamento exclusiva do jogo e uma convenção exclusiva do software. Trocar de Claude para Codex ou Ollama durante uma depuração. Verificar isolamento, continuidade da skill, identificação de uma revisão alterada e bloqueio de edição no editor errado. Simular uma ferramenta indisponível e uma atualização de skill que pede nova permissão. Validar primeiro Unity e um repositório de software. As demais integrações entram conforme demanda, sem exigir todas as engines instaladas.

## Referências de produto

- [OpenClaw](https://docs.openclaw.ai/web/control-ui/feature-reference) inspira a gestão por agente e a revisão de skills aprendidas.
- [Hermes Agent](https://hermes-agent.nousresearch.com/) inspira a continuidade de memórias e skills entre sessões.
- [Dust Sidekick](https://docs.dust.tt/changelog/introducing-sidekick-your-ai-assistant-for-building-better-agents) inspira a conversão de conversa em agente e a aprovação de sugestões.
- [Letta](https://docs.letta.com/configuration/memory) inspira a inspeção das memórias e a comparação entre versões.
