# Rover Mk-I — diário privado

Blog Node.js sem dependências externas, preparado para Render. O blog inteiro, o estúdio de edição e a API exigem autenticação. Os artigos são gravados no sistema de arquivos; no plano Free do Render esse armazenamento é efêmero e pode ser perdido após reinícios ou novos deploys. Apenas artigos com status **Publicado** aparecem no blog após o login.

## Segurança e credenciais

- Não coloque senhas, cookies ou `.env` no Git. O `.gitignore` exclui arquivos de ambiente e dados locais.
- Configure `ADMIN_EMAIL` e `ADMIN_PASSWORD` no painel do Render como variáveis privadas; não as salve no repositório.
- A senha compartilhada na conversa não deve ser reutilizada. Troque-a por uma senha nova, forte e exclusiva antes de configurar o serviço.
- `SESSION_SECRET` é gerado pelo Blueprint. As sessões expiram após 12 horas; alterar a senha invalida sessões existentes.
- O login usa cookie `HttpOnly`, `SameSite=Lax`, proteção de origem e limite de tentativas. O servidor só serve arquivos de uma lista explícita e não publica o código-fonte.

## Deploy no Render

1. Envie esta pasta a um repositório GitHub privado ou público.
2. No Render, crie um **Blueprint** a partir desse repositório e aplique `render.yaml`.
3. Quando solicitado, informe `ADMIN_EMAIL` e uma senha nova em `ADMIN_PASSWORD`. Não coloque os valores no YAML.
4. Aguarde o deploy e abra o endereço `onrender.com` da aplicação. Todo o site solicitará login.

O Blueprint cria um serviço Node no plano **Free**, sem disco persistente. O sistema de arquivos desse plano é efêmero: artigos podem ser perdidos após reinícios ou novos deploys. Antes de alterações ou deploys, exporte um backup dos artigos pelo estúdio e guarde-o fora do serviço. O endpoint `/healthz` é público para a verificação de saúde e não revela conteúdo.

Não publique esta versão como GitHub Pages: Pages é hospedagem estática e não aplica a autenticação do servidor. O workflow de publicação estática foi removido para evitar um deploy acidental sem login.

## Uso local

Com Node.js 20 ou superior, defina `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `SESSION_SECRET` (mínimo 32 caracteres aleatórios) e, opcionalmente, `DATA_DIR`; em seguida execute `npm start`. Os dados locais ficam em `data/posts.json`, ignorado pelo Git.

`npm test` executa testes de integração para login, rotas privadas, validação e persistência. `server.ps1` e `start-server.bat` são apenas para pré-visualização estática local; não fornecem autenticação e escutam somente em `127.0.0.1`.

## Editor

O editor aceita texto simples e uma sintaxe Markdown limitada:

- `# Seção`, `## Subseção`, `- item` e `> citação`
- `**negrito**`, `*itálico*`, `` `código` `` e `[link](https://exemplo.com)`

O conteúdo é escapado ao renderizar e links só aceitam HTTP, HTTPS ou mailto. Exporte backups JSON pelo estúdio e guarde-os em local seguro.

## Aparência

Interface original de ficção científica retrô: painéis de telemetria, indicadores segmentados, azul/ciano e âmbar. Não utiliza logotipos ou imagens de franquias.
