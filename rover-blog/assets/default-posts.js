window.DEFAULT_POSTS = [
  {
    "id": "diario-rover-mk-i",
    "title": "Rover Mk-I: uma plataforma modular feita para evoluir",
    "category": "Projeto",
    "excerpt": "O diário de bordo do rover de exploração: reaproveitamento, arquitetura distribuída e documentação aberta.",
    "body": "# Uma ideia, várias etapas\n\nO Rover Mk-I é uma plataforma experimental de baixo custo. A proposta é começar com um chassi simples e documentar cada etapa para que outras pessoas possam adaptar o projeto.\n\n## Princípios do projeto\n\n- Priorizar componentes reaproveitados e verificar suas especificações antes da montagem.\n- Manter os subsistemas modulares para facilitar testes e futuras melhorias.\n- Registrar decisões, limitações e mudanças no diário de bordo.\n\nA documentação é um ponto de partida: valide cada componente e conexão com os respectivos datasheets antes de alimentar o circuito.",
    "status": "published",
    "createdAt": "2026-12-03",
    "updatedAt": "2026-12-03"
  },
  {
    "id": "lista-inicial-de-materiais",
    "title": "Lista inicial de materiais e possibilidades de reaproveitamento",
    "category": "Materiais",
    "excerpt": "Uma lista de referência para planejar o protótipo, separando componentes sugeridos de itens que precisam de validação.",
    "body": "# Materiais sugeridos\n\n- Motores recuperados de robô aspirador, após conferir tensão e corrente nominais.\n- Placas de desenvolvimento ESP32-C3, ESP32 DevKit ou Arduino Nano, conforme a função planejada.\n- Servos para a garra; a quantidade depende da mecânica escolhida.\n- Conversor step-down e driver de motor dimensionados para as cargas reais.\n\n## Segurança e dimensionamento\n\nBaterias recuperadas exigem inspeção, proteção e carregamento compatível com sua química. Não conecte células danificadas nem ligue motores, servos ou placas sem confirmar tensão, corrente de pico, polaridade e capacidade da fonte.\n\nA lista é um guia de planejamento, não um esquema elétrico validado. Consulte os datasheets e teste cada subsistema com limitação de corrente.",
    "status": "published",
    "createdAt": "2026-12-03",
    "updatedAt": "2026-12-03"
  },
  {
    "id": "proximos-passos",
    "title": "Próximos passos: do chassi de testes à documentação",
    "category": "Roadmap",
    "excerpt": "Rascunho do roteiro de evolução do rover. Edite este texto no estúdio antes de publicar.",
    "body": "# Roteiro de evolução\n\nEste é um rascunho editável. Registre aqui os testes concluídos, os resultados e as próximas melhorias planejadas.\n\n## Notas de bancada\n\n- Documentar o chassi e a eletrônica usados no protótipo.\n- Validar os sensores em condições controladas.\n- Publicar fotos, diagramas e código quando estiverem revisados.",
    "status": "draft",
    "createdAt": "2026-12-03",
    "updatedAt": "2026-12-03"
  }
];
