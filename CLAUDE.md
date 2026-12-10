# NotaMotors

SaaS para quem vende veículos (seminovos, concessionárias 0 km e lojas de motos): estoque, vendas, métricas e NF-e nas regras da reforma tributária. Diferencial proposto: formalização guiada.

Situação em 27/11/2026: bloco Base pronto, exceto a publicação (aguarda escolha de provedor e custo). Bloco Cadastros pronto em 30/11/2026 (empresa, pessoas, veículos). Bloco Estoque pronto em 30/11/2026 (entrada por compra, reserva, custos de preparação, telas). Bloco Vendas pronto em 30/11/2026 (rascunho, confirmação, troca, cancelamento, nota externa, telas). Marco 1 pronto exceto a publicação (teste de NF-e aguarda certificado A1). Equipe pronta (convite por link, remoção, vendido por). Um desenvolvedor, cerca de 2 horas por dia. Início do desenvolvimento: 30/11/2026. Responda em português do Brasil.

## Comandos

Requisitos: Node 22+, pnpm 10 e Docker. No Fedora o Node vem sem corepack; o pnpm foi instalado com `npm install -g pnpm@10 --prefix ~/.local`.

Primeira vez: `cp .env.example .env`, `docker compose up -d --wait`, `pnpm install`, `pnpm --filter @notamotors/api db:migrate`.

Volume do Postgres criado antes de 27/11/2026 não tem o papel `notamotors_app` (o `init.sql` só roda num volume novo). Criar uma vez: `docker exec notamotors-postgres psql -U notamotors -c "CREATE ROLE notamotors_app LOGIN PASSWORD 'notamotors_app'"`.

| Comando          | O que faz                                                                 |
| ---------------- | ------------------------------------------------------------------------- |
| `pnpm install`   | Instala todas as dependências do monorepo                                 |
| `pnpm dev`       | Sobe API (http://localhost:3000/api) e web (http://localhost:5173) juntas |
| `pnpm test`      | Roda os testes de todos os pacotes (Vitest)                               |
| `pnpm typecheck` | Confere os tipos de todos os pacotes                                      |
| `pnpm lint`      | ESLint em todo o repositório                                              |
| `pnpm format`    | Prettier em todo o repositório                                            |
| `pnpm build`     | Compila tudo, na ordem das dependências                                   |
| `pnpm check`     | lint + typecheck + test (rodar antes de encerrar a sessão)                |

## Stack (decidido em 26/11/2026)

- TypeScript em todo o projeto.
- Monorepo com pnpm workspaces (sem Turborepo por enquanto):
  - `apps/web`: React + Vite, React Router 8, TanStack Query, React Hook Form + `@hookform/resolvers` com os schemas Zod de `packages/shared`. CSS próprio (`src/styles.css`, tokens com tema claro/escuro), sem biblioteca visual. Visual "painel profissional" (30/11/2026): menu lateral (`AppLayout`, gaveta no celular), fonte Inter via `@fontsource/inter`, ícones SVG próprios em `src/components/icons.tsx`.
    - Proteção de rota só com dados do servidor: `RequireAccess` (sem sessão → `/login`; bloqueada → `/checkout`), `RequireSession`, `GuestOnly` (`src/auth/guards.tsx`).
    - Qualquer 401 zera o `/auth/me`; qualquer 402 `ACCESS_BLOCKED` recarrega o `/auth/me` (`src/api/query-client.ts`).
    - Testes de tela com a API simulada: `mockApi()` e `renderApp()` em `src/test/render-app.tsx`.
    - Escolha com busca na API: `SearchPicker` (`src/components/search-picker.tsx`). Erros do servidor nos campos: `applyServerErrors` (400 e 422 com `fields`).
  - `apps/api`: NestJS (compilado com SWC).
  - `apps/site` (marco 2): landing page em HTML pré-renderizado.
  - `packages/shared`: tipos e schemas Zod usados por web e API.
  - `packages/fiscal`: regras fiscais e a interface `FiscalIssuer` (o "EmissorFiscal"), com `FakeFiscalIssuer` para testes, `FocusNfeIssuer` (só homologação, ativado por `FOCUS_NFE_TOKEN_HOMOLOGACAO`) e `PendingFiscalRules` (recusa emissão até haver regra validada). Todo código fiscal da nota (CFOP, NCM, CSTs, origem, finalidade, presença, frete, consumidor final, indicador da IE) vem de `FiscalCodes`, nunca fixo.
- Tudo em ESM (`"type": "module"`): o NestJS 12 só funciona como ESM. Imports relativos no backend e nos pacotes levam extensão `.js` (`./app.module.js`).
- Pacotes internos: o código-fonte é usado direto no front e nos testes (condição `@notamotors/source`); a API rodando em Node usa o `dist` compilado, por isso `pnpm dev` compila `packages/*` antes de subir.
- TypeScript fixo em 6.0 (`~6.0.3`): a 7.0 (versão em Go) ainda não é suportada pelo typescript-eslint.
- Versões instaladas na base: NestJS 12, Vite 8, Vitest 5, ESLint 10, React (última). Sem `jest-dom` (tipos incompatíveis com Vitest 5).
- PostgreSQL 18 + Drizzle (driver `pg`). Local no Docker para desenvolvimento e testes; Postgres gerenciado (região São Paulo) só na publicação. O código lê apenas `DATABASE_URL`.
- Banco: IDs UUID v7 (`uuidv7()` do Postgres 18); enums do Postgres para status, papéis e regimes; sem `ON DELETE CASCADE`; constraints que o Drizzle não gera (ex.: `EXCLUDE`) vão em migração SQL escrita à mão (`db:generate --custom`).
- RLS como segunda barreira de isolamento entre lojas:
  - Dois papéis no banco: `notamotors` (dono das tabelas, migrações; `DATABASE_ADMIN_URL`) e `notamotors_app` (API; `DATABASE_URL`), que não é dono e nunca ignora o RLS.
  - Toda consulta de dados da loja roda em `withTenant(db, { storeId, userId }, tx => ...)` (`apps/api/src/db/tenant.ts`), que define `app.store_id`/`app.user_id` só para a transação. Sem contexto, nenhuma linha aparece.
  - Tabela nova da loja: na mesma migração, `ENABLE ROW LEVEL SECURITY` + política `store_id = app_current_store_id()` (ver `0003_row_level_security.sql`), e teste de isolamento como em `src/db/tenant-isolation.test.ts`. Os privilégios da API já vêm por `ALTER DEFAULT PRIVILEGES`.
  - `users` e `sessions` ficam sem RLS de propósito (identidade, acessadas só pelo módulo de auth).
- Login próprio: e-mail e senha com argon2id; sessão no Postgres (`sessions`), token no cookie `nm_session` (httpOnly, SameSite=Lax, Secure em produção).
- Guard global `SessionGuard` fechado por padrão: toda rota exige sessão; rotas abertas usam `@Public()`. O contexto de quem está logado vem de `@CurrentAuth()` (`userId`, `storeId`, `role`).
- Guard global `AccessGuard` (depois do `SessionGuard`): loja bloqueada recebe **402** `{ code: 'ACCESS_BLOCKED', reason, message }`. Regra em `apps/api/src/access/compute-access.ts` (função pura, `now()` do banco). Rotas que funcionam bloqueadas: `@AllowBlocked()` (hoje `/auth/me` e `/auth/logout`; depois o checkout). `past_due` bloqueia até a regra de carência ser decidida.
- Testes: Vitest; banco real via Docker Compose para testes de integração.
- Filas: adiar; tendência para pg-boss quando houver emissão.
- XML e DANFE em armazenamento compatível com S3.
- Publicação (decidido em 09/12/2026): API no Fly.io (`gru`, São Paulo), Postgres 18 no Neon (`sa-east-1`), telas estáticas em CDN. Detalhes em `docs/publicacao.md`.
- Código em inglês; telas e mensagens em português.

## Escopo atual: marco 1 (estoque e vendas, SEM nota)

Marcos em aberto como proposta. Horas são estimativas.

| Bloco                                                                                   | Horas   |
| --------------------------------------------------------------------------------------- | ------- |
| Base: projeto, banco, login, separação por loja, trava de acesso, publicação            | 30 a 50 |
| Cadastros: empresa (CNPJ, inscrição estadual, regime), clientes, fornecedores, veículos | 25 a 40 |
| Teste antecipado de NF-e de veículo em homologação (depende de certificado A1)          | 10 a 15 |
| Estoque com custos e crédito presumido por veículo                                      | 25 a 40 |
| Venda com veículo recebido na troca                                                     | 20 a 30 |

Ordem: Base → Cadastros → teste de NF-e (se houver certificado; senão desce na fila) → Estoque → Vendas.

Fluxo do produto:

1. Compra ou troca: o veículo entra com placa, chassi, RENAVAM, vendedor, valor e nota de entrada.
2. Estoque: custos de preparação somam ao veículo. Estados: disponível, reservado, vendido.
3. Venda: comprador, preço e pagamento. Veículo recebido na troca volta ao passo 1.

Loja sem cadastro fiscal completo usa estoque e vendas, mas não emite nota.

## Modelo de dados do marco 1 (aprovado em 26/11/2026)

- `stores`: uma loja = um CNPJ. Nome obrigatório; CNPJ, IE e UF opcionais (o cadastro inicial pede só o nome). `fiscal_status`: `incomplete` | `complete`.
- `store_tax_regimes`: regime (`simples` | `regular`) com `valid_from`/`valid_to`; sem períodos sobrepostos por loja.
- `users`, `memberships` (papel por loja: `owner`, `seller`; `deactivated_at` = removido da equipe, sem acesso, vínculo mantido para as vendas antigas).
- `store_invites` (migração `0009`): convite por link (hash do token, 7 dias, uso único). Quem abre o link não tem loja no contexto: busca pela função `app_invite_by_token` (`SECURITY DEFINER`, só pelo hash exato). Uma loja por pessoa no marco 1: e-mail com conta não é convidado.
- `sessions`: usuário, loja ativa, hash SHA-256 do token (o token só existe no cookie), `expires_at` (30 dias, pelo relógio do banco), `revoked_at`.
- `subscriptions` (uma por loja): `status` (`trialing` | `active` | `past_due` | `canceled`), `trial_ends_at`, `current_period_end`, `manual_grant` (loja piloto), campos do gateway nulos até o marco 2.
- `parties` (pronta, migração `0004`): clientes e fornecedores na mesma tabela, sem marcação de papel (o papel vem do uso). PF/PJ, CPF ou CNPJ opcional e único por loja, nome/razão social, nome fantasia, MEI, regime da PJ (copiado na compra), IE, contato, endereço com código IBGE. Sem exclusão.
- `vehicles` (pronta, migração `0005`): identidade física (chassi, RENAVAM, placa, marca, modelo, versão, anos, cor, combustível, `category`). Chassi obrigatório (17 caracteres) e único por loja; RENAVAM e placa opcionais (0 km), RENAVAM único por loja. Combustível com lista própria (código da NF-e no marco 2). Sem exclusão.
- `stock_entries` (pronta, migração `0006`): cada passagem do veículo pelo estoque (status, reserva com pessoa e prazo, data e km de entrada, `asking_price` opcional). Uma entrada aberta (não vendida) por veículo.
- `acquisitions` (pronta, `0006`): compra ou troca, uma por entrada; vendedor + cópia do tipo fiscal do vendedor na data (PF, MEI, PJ Simples, PJ regular); valor; nota de entrada (chave, número, série, emitente; arquivo quando houver S3). Vendedor sem CPF/CNPJ ou PJ sem regime → 422. `presumed_credit_amount` nulo e `presumed_credit_validated` falso.
- `preparation_costs` (pronta, migração `0007`): custos da entrada de estoque (categoria, descrição, valor, data, fornecedor opcional). Custo total calculado na leitura, nunca gravado. Editar/excluir só enquanto a entrada não foi vendida (409 depois).
- `status_events` (pronta, `0006`): histórico de status da entrada de estoque. Só cresce: a API não tem `UPDATE`/`DELETE`.
- `sales` (pronta, migração `0008`): entrada de estoque, comprador, quem vendeu (`salesperson_user_id`, FK composta para `memberships`), data, preço, status (`draft` | `confirmed` | `cancelled`), `external_invoice_key` (nota emitida fora até o marco 2). No máximo uma venda em aberto (rascunho ou confirmada) por entrada. Confirmar exige comprador com CPF/CNPJ e soma dos pagamentos = preço. Cancelar confirmada: só o dono; com troca, bloqueado no marco 1.
- `sale_payments` (pronta, `0008`): forma (pix, dinheiro, financiamento, cartão, transferência, `trade_in`) e valor; `trade_in` guarda o veículo e o km no rascunho e aponta para a nova `acquisition` depois de confirmar.
- `acquisitions`, dados do RENAVE (migração `0011`, opcionais): CRV e código de segurança (só o dono vê; código criptografado desde a migração `0013`, coluna `crv_security_code_encrypted`, mesmo `SecretBox` do certificado, contexto da loja e da entrada de estoque), assinatura do vendedor (eletrônica com data e hora, ou firma com data), identificação prévia ou vistoria. Edição só do dono e antes da venda. Lista do que falta: `renaveChecklist` em `packages/shared`.
- `store_certificates` (migração `0012`): certificado A1 da loja. Guarda titular, CNPJ, série, impressão digital e validade; `.pfx` e senha criptografados (AES-256-GCM, `SecretBox` em `apps/api/src/crypto/secret-box.ts`, chave em `CERTIFICATE_ENCRYPTION_KEY`, a mesma para todos os segredos da loja; provider global `SECRET_BOX`). Um ativo por loja; o desativado perde o arquivo e a senha. Recusa senha errada, vencido e CNPJ diferente do da loja. Envio e remoção só do dono. A emissão confere o certificado na hora.
- `invoice_issuances` (migração `0010`): pedido de NF-e por venda confirmada; referência única enviada ao provedor; um pedido ativo por venda; webhook acha a loja pela função `app_issuance_store_by_reference`. Serviço `InvoiceIssuanceService`, emissor falso e regras pendentes por padrão. Rotas na venda: `GET`/`POST /api/sales/:id/issuance` (emitir: só o dono) e `POST /api/sales/:id/issuance/cancel` (cancelar com justificativa de 15 a 255 caracteres, só o dono; prazo decidido pela SEFAZ, nunca no código). Migração `0015`: colunas do cancelamento; nota cancelada mantém chave e número. Venda com nota em andamento ou autorizada não aceita chave externa nem cancelamento da venda.
- `invoice_corrections` (migração `0016`): cartas de correção (CC-e) da nota autorizada; uma linha por envio, aceito ou recusado pela SEFAZ; só cresce (`REVOKE UPDATE, DELETE`). Até 20 autorizadas por nota, vale a última (documentação da Focus). Rotas `GET`/`POST /api/sales/:id/issuance/corrections` (enviar: só o dono). `invoice_issuances` ganhou a chave composta `(store_id, id)`.
- `files`: referência a objetos no S3.
- Todas as tabelas: `store_id`, FKs compostas `(store_id, id)`, `created_at`, `updated_at`, `created_by`.
- CNPJ e IE sempre como texto, sem pontuação, em maiúsculas (CNPJ alfanumérico, IN RFB 2.229/2024). Dígito verificador do CNPJ em `packages/shared/src/cnpj.ts` (conferido com o exemplo oficial `12.ABC.345/01DE-35`).
- Permissões por papel: ações só do dono usam `requireOwner(auth, '<ação>')` (403 com mensagem em português).
- Resultados do painel (01/12/2026, antecipado do marco 2): `GET /api/dashboard/financial`, só o dono; lucro **bruto** (venda − compra − preparação) e lucro **líquido** (bruto − despesas fixas dos meses que começam no período), os dois antes de impostos e comissões.
- `store_expenses` (migração `0014`): despesas fixas da loja por mês de competência (`reference_month`, sempre dia 1), categoria, descrição, valor. Só o dono vê e lança (`/api/expenses`, tela `/app/despesas`); pode excluir. "Copiar do mês anterior" só num mês vazio (trava por loja e mês). Sem recorrência automática nem contas a pagar.
- Vendedor (decidido em 30/11/2026) vê só o valor do veículo: o servidor esconde valor de compra, custos, custo total e margem; entrada por compra e custos de preparação são só do dono.
- Marco 2: `webhook_events` (único por `(gateway, event_id)`), contador de notas por loja e período.

## Entrada, teste grátis e pagamento (definido em 26/11/2026)

Caminho: landing page → cadastro curto → dashboard com 14 dias grátis → checkout.

| Rota        | Tela           | Quem acessa                          | O que tem                                              |
| ----------- | -------------- | ------------------------------------ | ------------------------------------------------------ |
| `/`         | Landing page   | todos                                | Produto, preço, botões de cadastro e de login          |
| `/cadastro` | Cadastro curto | visitante                            | Nome, e-mail, senha e nome da loja                     |
| `/login`    | Login          | visitante                            | E-mail e senha                                         |
| `/app`      | Dashboard      | conta com teste ou assinatura ativos | Estoque, vendas, guia de formalização; nota e métricas |
| `/checkout` | Assinatura     | conta logada                         | Pagamento no gateway                                   |

- Conta nova: `/` → `/cadastro` → `/app`. O cadastro não pede CNPJ nem cartão.
- Quem já tem conta: `/login` → `/app`.
- Teste vencido sem assinatura: `/login` ou `/app` levam a `/checkout`.
- A loja vai ao checkout quando o teste acaba, ou antes, se quiser emitir nota.
- Até existir a landing (marco 2), `/` redireciona para `/login`.

Regras do teste grátis:

- Dura 14 dias, sem cartão. Libera estoque, vendas e o guia de formalização. Não emite nota.
- Ao vencer, bloqueia o dashboard, mas os dados ficam guardados.
- A loja piloto é liberada manualmente (`manual_grant`), sem pagar.

Quem pode emitir nota (conferido no servidor): assinatura ativa **e** cadastro fiscal completo (CNPJ, IE e certificado digital). `fiscal_status` é recalculado a cada alteração dos dados fiscais ou do certificado.

Regras de implementação:

- O servidor decide o acesso (em teste, assinante, teste vencido) em toda rota da API do dashboard, por um guard global. Nunca confiar no navegador nem no relógio dele. A situação de acesso é calculada a cada requisição, nunca gravada.
- Datas salvas em UTC (`timestamptz`).
- Pagamento só é confirmado pelo webhook do gateway, com assinatura verificada, nunca pelo retorno do navegador.
- O mesmo webhook recebido duas vezes não muda o resultado.
- Nunca receber nem guardar dados de cartão: usar o checkout do próprio gateway.
- Landing page entregue como HTML pré-renderizado.
- Testes obrigatórios: teste ativo, teste vencido, assinatura ativa, nota bloqueada durante o teste, webhook repetido.

Ordem de construção:

- Marco 1: cadastro, login, trava de acesso (guard global) e dashboard (estoque e vendas). O modelo já guarda a data de fim do teste e a situação da assinatura.
- Marco 2: guia de formalização, nota, métricas, landing page, checkout e webhook.

Em aberto (perguntar antes de implementar): gateway de pagamento; preço (proposta antiga: R$ 99,90 por loja ao mês com 50 notas; estudo de custo e concorrentes em `docs/preco.md`, sugestão a validar com a loja piloto: R$ 139,90 com 100 notas, fundador R$ 119,90 por 12 meses); pagamento atrasado e assinatura cancelada; contagem de notas por loja; como impedir teste repetido (sugestão: e-mail único e, ao preencher o CNPJ, conferir se ele já usou teste).

## Fora do marco 1 (não começar sem pedido)

- Marco 2: guia de formalização e certificado digital; cálculo de ICMS, IBS e CBS e imposto estimado; NF-e de entrada e saída por API fiscal; cancelamento, carta de correção, DANFE e XMLs; métricas e alerta de venda sem nota; landing, checkout e webhook.
- Etapas 2 e 3: motos, demais estados, veículos 0 km e Imposto Seletivo.
- Depois da versão 1: integração com RENAVE, consignação, NFS-e, financeiro.

## Regras de engenharia

- Dinheiro nunca em float: `NUMERIC(14,2)` no banco; centavos inteiros no código (tipo `Money` em `packages/shared/src/money.ts`), conversão só na camada de repositório (`moneyFromDecimal`/`moneyToDecimal`).
- Todo dado pertence a uma loja. Toda consulta filtra pela loja do usuário autenticado, e o RLS do Postgres bloqueia o resto. Cada recurso novo tem teste provando que uma loja não acessa dados de outra.
- Regras fiscais ficam em `packages/fiscal`, por estado, regime e data de vigência. Alíquotas e códigos em tabelas com vigência, nunca fixos no código.
- A API fiscal (recomendada: Focus NFe; comparação em `docs/api-fiscal.md`) fica atrás da interface `EmissorFiscal`. A emissão é idempotente: a mesma venda nunca gera duas notas.
- Certificados digitais e senhas criptografados; nunca em log, repositório ou teste.
- LGPD: dados de teste fictícios; XMLs de exemplo sem dados pessoais.
- Durante o desenvolvimento, emitir nota somente em homologação, nunca em produção.

## Regras fiscais

- NÃO inventar alíquota, CST, cClassTrib, CFOP, NCM ou prazo. Sem fonte oficial, parar, perguntar e anotar em `docs/pendencias-contador.md`.
- Cálculo sem validação de contador fica marcado como não validado e não vai para produção.

Contexto conferido em 26/11/2026 (reconferir antes de cada entrega):

- CBS substitui PIS e Cofins em 1/1/2027; IBS substitui ICMS e ISS aos poucos até 2033.
- IBS e CBS na NF-e: regime regular desde 3/8/2026; Simples Nacional a partir de 1/3/2027.
- Usado comprado de pessoa física ou MEI: a partir de 2027, o regime regular tem crédito presumido de IBS/CBS, só na revenda do mesmo veículo, vinculado ao RENAVAM. A nota de entrada usa `indBemMovelUsado`. Guardar tipo do vendedor, valor, RENAVAM e nota de entrada desde o marco 1. Não calcular o valor do crédito sem regra validada.
- Usados têm base reduzida de ICMS (Convênio 15/1981); a alíquota varia por estado.
- RENAVE é obrigatório também para usados (Res. Contran 1.026/2026, prazo de adequação ~29/09/2026) e cada registro pede NF-e emitida de forma sincronizada. Sistemas de gestão de lojas (como o NotaMotors) **não podem ser integradoras**: integrar com uma integradora autorizada. Detalhes em `docs/renave.md`.
- Revenda de carros ou motos usados não cabe no MEI.
- Marco 2, proposta: calculadora oficial da Receita (Java) como serviço separado, atrás de um adaptador. A versão 1.7.2 não emite NF-e e só tem as alíquotas de 2026.

## Pendências

- Certificado A1 para o teste de homologação: o envio já existe no app (09/12/2026); falta o certificado real da loja piloto.
- Estado piloto: **Rio Grande do Norte (Parelhas)**, decidido em 01/12/2026. NF-e do RN é autorizada pela SVRS.
- RENAVE: a loja piloto **não aderiu** (01/12/2026) e o prazo venceu em ~28/09/2026, sem prorrogação achada. Integradora a escolher: candidatas IntegraRenave, Renavix e Renave Fácil, nenhuma com autorização comprovada; perguntas prontas em `docs/renave.md`.
- API fiscal: recomendação **Focus NFe** (`docs/api-fiscal.md`), a confirmar com o suporte (idempotência do `ref`, homologação no plano). As duas candidatas exigem certificado A1 até em homologação.
- Publicação (fim do bloco Base): escolher provedor para API, front e Postgres (região São Paulo) e o custo mensal aceitável. Comparação em `docs/publicacao.md`. **Decidido em 09/12/2026: Fly.io (`gru`) para a API + Neon (`sa-east-1`) para o Postgres**, ~US$ 25–30/mês. Falta: teto de custo e domínio. Banco gerenciado precisa ser PostgreSQL 18 (`uuidv7()`).
- Inscrição estadual: só o formato genérico é conferido; regra por UF aguarda fonte oficial (`docs/pendencias-contador.md`, item 1).

## Como trabalhar

- Sessões de cerca de 2 horas: uma tarefa pequena por vez.
- Antes de codar, mostrar um plano curto. Mudança no modelo de dados ou dependência nova precisa de aprovação.
- Terminar com `pnpm check` passando e atualizar `docs/progresso.md`: o que foi feito, bloco, horas gastas e próximo passo.
- Perto de 28/12/2026, comparar horas previstas e reais e rever as datas.
- Quando uma decisão mudar, atualizar este arquivo.
