# Progresso

## 10/12/2026 · Sessão 39 · Carta de correção

**Horas:** ≈ 1,5 h (ajustar com o tempo real)

**Bloco:** NF-e (marco 2, antecipado a pedido). Aprovada na sessão: tabela `invoice_corrections`.

**Feito**

- Migração `0016_invoice_corrections`:
  - tabela `invoice_corrections`, com RLS;
  - só cresce: `REVOKE UPDATE, DELETE` para a API, como em `status_events`;
  - `invoice_issuances` ganhou a chave composta `(store_id, id)`, para a FK composta das cartas.
- `packages/fiscal`: `correct` no emissor falso e na Focus (`POST /v2/nfe/{ref}/carta_correcao` com `correcao`).
- Rotas:
  - `GET /api/sales/:id/issuance/corrections`: lista as cartas (dono e vendedor);
  - `POST` na mesma rota: envia uma carta (só o dono).
- Regras do envio:
  - só para nota autorizada (a cancelada mantém a lista, sem envio);
  - texto de 15 a 1000 caracteres;
  - no máximo 20 autorizadas por nota;
  - recusa da SEFAZ gravada;
  - provedor sem resposta: 503 sem gravar.
- Tela da venda, "Carta de correção":
  - lista com número, data e "vale esta" na última autorizada;
  - recusas com a mensagem da SEFAZ;
  - formulário com o que não pode ser corrigido (fonte: Focus).
- Testes:
  - pacote `fiscal`;
  - API: autorizada, recusada, nota cancelada, limite de 20, provedor fora do ar, vendedor, texto curto;
  - isolamento: a tabela entra na lista e a API não altera nem apaga cartas;
  - tela.
- `pnpm check` passando (433 testes). Migração aplicada no banco local.

**Próximo passo**

- Contador: a norma do que a CC-e não pode corrigir e se há prazo no RN.
- DANFE e XMLs, quando houver armazenamento S3.

## 10/12/2026 · Sessão 38 · Cancelamento da NF-e

**Horas:** ≈ 2 h (ajustar com o tempo real)

**Bloco:** NF-e (marco 2, antecipado a pedido). Aprovado na sessão: colunas do cancelamento em `invoice_issuances`.

**Feito**

- Migração `0015_invoice_cancellation`:
  - colunas `cancelled_at`, `cancel_reason`, `cancel_sefaz_code` e `cancel_sefaz_message`;
  - a nota cancelada mantém chave e data de autorização (check);
  - a situação "cancelada" exige data e motivo (check).
- `packages/fiscal`:
  - `cancel` na interface do emissor, no emissor falso e na Focus (`DELETE /v2/nfe/{ref}` com `justificativa`);
  - a consulta e o webhook passam a reconhecer `cancelado`.
- `POST /api/sales/:id/issuance/cancel`, só o dono:
  - justificativa de 15 a 255 caracteres;
  - recusa da SEFAZ fica gravada e a nota continua autorizada;
  - resposta perdida: a API consulta a nota antes de concluir; provedor fora do ar: 503;
  - cancelamento feito fora, avisado pelo webhook, também é registrado.
- O prazo de cancelamento não está no código (CLAUDE.md, "Regras fiscais"): quem decide é a SEFAZ. Texto da Focus em `docs/api-fiscal.md`.
- Depois de cancelar a nota, a venda pode ser cancelada ou ter uma nota nova (nova referência).
- Tela: "Cancelar nota" com justificativa; mostra data e motivo do cancelamento ou a recusa da SEFAZ.
- Testes: pacote `fiscal`, API e tela.
- `pnpm check` passando (419 testes).

**Atenção**

A `0015` foi gerada em cima da `0014` (despesas), que a outra sessão deixou sem commit ao parar. Os commits precisam sair nessa ordem.

**Próximo passo**

- Perguntar ao contador o prazo de cancelamento no RN e a fonte (`docs/pendencias-contador.md`).
- Carta de correção, quando for pedida.

## 09/12/2026 · Sessão 37 · Despesas fixas e lucro líquido

**Horas:** ≈ 2 h (ajustar com o tempo real)

**Bloco:** marco 2, métricas (antecipado a pedido). Aprovado na sessão: tabela nova `store_expenses`.

**Feito**

- Migração `0014_store_expenses`, com RLS e teste de isolamento. A despesa conta por **mês de competência** (`reference_month`), não por dia: é mais fiel a aluguel e salário e simplifica o painel. Mudança em relação à proposta, que falava em data.
- API `/api/expenses`, só do dono:
  - listar o mês com o total;
  - lançar, editar e excluir;
  - "copiar do mês anterior", que só funciona num mês vazio. A trava por loja e mês impede cópia dupla com dois cliques ao mesmo tempo, e há teste disso;
  - mês no futuro → 422.
- Painel:
  - cards "Despesas fixas" e "Lucro líquido" (com margem);
  - o gráfico de 6 meses ganhou a série "Lucro líquido", na cor aqua do slot 3 da paleta, validada no claro e no escuro;
  - o rótulo negativo pequeno do eixo deixou de colar no "R$ 0";
  - link "Lançar despesas fixas".
- Tela `/app/despesas` (menu "Despesas", só para o dono): navegação entre meses, total, formulário, exclusão com confirmação e cópia do mês anterior.
- Testes: schema, API (11 casos, incluindo vendedor 403 e isolamento), painel e telas (9 casos). Conferido no navegador com a conta de teste: despesas de novembro (R$ 11.730) copiadas para dezembro; em "Mês passado", lucro bruto de R$ 15.400 e líquido de R$ 3.670.

**Próximo passo**

Configurar a publicação (Fly.io + Neon). Depois, se fizer falta: despesa recorrente automática ou comissão do vendedor.

## 09/12/2026 · Sessão 36 · Emitir nota na venda

**Horas:** ≈ 1,5 h (ajustar com o tempo real)

**Bloco:** NF-e (marco 2, antecipado a pedido). Decidido na sessão: só o dono emite.

**Feito**

- Rotas:
  - `GET /api/sales/:id/issuance`: último pedido de nota da venda (dono e vendedor);
  - `POST /api/sales/:id/issuance`: emite (só o dono). Pedir de novo usa a mesma referência: atualiza a situação e nunca cria outra nota.
- O `POST` passa pelas regras que já existiam:
  - assinatura ativa;
  - cadastro fiscal completo com certificado;
  - endereço do comprador;
  - regras fiscais validadas. Hoje elas estão pendentes, então a resposta é 422 com essa mensagem.
- Uma venda, uma nota, nos dois sentidos (409):
  - venda com chave de nota externa não emite pelo NotaMotors;
  - venda com nota em andamento ou autorizada não aceita chave externa nem cancelamento.
- Tipo `SaleIssuanceResponse` e rótulos das situações em `packages/shared` (`invoice-issuance.ts`).
- Tela da venda, seção "Nota fiscal" (`SaleIssuanceSection`):
  - botão "Emitir nota", "Atualizar situação" enquanto processa e "Tentar emitir de novo" depois de rejeição ou falha;
  - chave e número quando autorizada;
  - mensagem do servidor ou da SEFAZ;
  - com nota pelo sistema, somem o campo de chave externa e o cancelamento.
- Testes:
  - API por HTTP: permissão, teste grátis, regras pendentes, chave externa, cancelamento bloqueado, isolamento entre lojas;
  - tela: emitir e atualizar, autorizada, recusa, vendedor, chave externa.
- `pnpm check` passando (385 testes).

**Próximo passo**

A primeira nota real depende de três coisas: o token da Focus, o certificado da loja piloto e as regras do contador. O cancelamento de NF-e é do marco 2.

## 09/12/2026 · Sessão 34 · Webhook da Focus NFe

**Horas:** ≈ 1 h (ajustar com o tempo real)

**Bloco:** teste de NF-e em homologação (sem token ainda).

**Feito**

- `POST /api/webhooks/focus-nfe` (`FocusNfeWebhookController`), pública, autenticada pelo cabeçalho `Authorization` = `FOCUS_NFE_WEBHOOK_SECRET` (comparação de tempo constante).
  - Sem o segredo configurado: 503. Segredo errado: 401.
- `applyWebhook` não confia no corpo do aviso:
  - só usa a referência, e só se ela existir no banco;
  - grava o que a consulta à Focus devolve;
  - aviso forjado, atrasado ou repetido não muda nada.
- Respostas:
  - 200 para aviso autenticado, mesmo com referência desconhecida (a Focus não reenvia sem fim);
  - 202 se a consulta à Focus falhar (o pedido fica aberto).
- Testes da rota por HTTP: sem segredo, segredo errado, aviso válido, repetido, forjado, desconhecido, Focus fora do ar e rota desligada. Teste do serviço com aviso forjado.
- `.env.example` com `FOCUS_NFE_WEBHOOK_SECRET`. Comando de cadastro do webhook em `docs/api-fiscal.md`.

**Próximo passo**

Com o token da Focus, a URL pública da API (publicação) e o certificado da loja piloto:

- cadastrar o webhook;
- emitir a primeira nota em homologação.

## 09/12/2026 · Sessão 33 · Nota de entrada editável depois da compra

**Horas:** ≈ 0,5 h (ajustar com o tempo real)

**Bloco:** Estoque (dados do RENAVE). Sem mudança no modelo de dados.

**Feito**

- Falha achada na conferência no navegador: a nota de entrada é item da lista do RENAVE, mas só podia ser informada na entrada por compra.
- `stockDocumentsInputSchema` (`packages/shared/src/stock.ts`): nota de entrada (chave, número, série, emitente) + dados do RENAVE, com as mesmas regras. `PUT /api/stock/:id/documents` passou a usar esse schema; continua só do dono e antes da venda.
- Formulário "Dados para o RENAVE" no detalhe do estoque com a seção "Nota de entrada".
- Testes: API (nota preenchida depois e chave inválida) e tela (preencher a nota, lista passa de 5 para 4 itens).
- Conferido no navegador com as contas de dono e de vendedor: preenchimento, código mascarado com "Mostrar", vendedor sem o código e sem editar.
- A API local caía ao subir porque o `dist` de `@notamotors/fiscal` estava desatualizado em relação ao `invoices.module.ts`, que já importa o `FocusNfeIssuer`. Resolvido com `pnpm --filter @notamotors/fiscal build`. O `pnpm dev` compila os pacotes só ao iniciar: rodar de novo depois de mudar `packages/*`.

**Próximo passo**

Despesas fixas (lucro líquido) ou configurar a publicação (Fly.io + Neon).

## 09/12/2026 · Sessão 32 · FocusNfeIssuer (homologação)

**Horas:** ≈ 1,5 h (ajustar com o tempo real)

**Bloco:** teste de NF-e em homologação (código pronto; falta token, certificado da loja piloto e regras do contador).

**Feito**

- `FocusNfeIssuer` em `packages/fiscal`, só homologação, com o `fetch` do Node (sem dependência nova). Detalhes e pontos a conferir em `docs/api-fiscal.md`, seção "Implementação".
- `FiscalCodes` ganhou os códigos que a Focus exige, todos sem valor padrão (CLAUDE.md, "Regras fiscais"):
  - origem do ICMS;
  - CST de PIS e de COFINS;
  - finalidade;
  - consumidor final;
  - presença do comprador;
  - frete;
  - indicador da IE do destinatário.
- As regras recebem o tipo de comprador (`buyer`).
- A nota leva o endereço e a IE do comprador. Sem rua, número, bairro, cidade e UF, a emissão é recusada (422) antes de chegar ao emissor.
- `FOCUS_NFE_TOKEN_HOMOLOGACAO` liga a Focus; sem ela, emissor falso. As regras continuam pendentes, então nenhuma nota é emitida ainda.
- `packages/fiscal/tsconfig.json` com os tipos do Node (`fetch`, `Response`).
- Testes:
  - emissor da Focus: 13 casos;
  - endereço do comprador na emissão;
  - escolha do emissor.
- `pnpm check` passando (359 testes).

**Próximo passo**

Com o token da Focus e o certificado da loja piloto:

- cadastrar a empresa;
- conferir os pontos listados em `docs/api-fiscal.md`;
- emitir a primeira nota em homologação com códigos dados pelo contador;
- fazer a rota de webhook com autenticação.

## 09/12/2026 · Sessão 31 · Estudo de preço

**Horas:** ≈ 0,5 h (ajustar com o tempo real)

**Bloco:** fora dos blocos do marco 1 (preço é decisão em aberto do marco 2)

**Feito**

- `docs/preco.md`: custo por loja (hospedagem + Focus NFe) com 1, 3, 10 e 30 lojas; dez concorrentes com preço de entrada, nota e RENAVE; perguntas para a loja piloto.
- Achados: quem inclui nota no plano de entrada cobra de R$ 70 a R$ 170; o mais parecido é o Revendou (R$ 139,90, nota sem limite, RENAVE via integradora RenaveAuto); nenhum fala em reforma tributária.
- Sugestão (não decidida): R$ 139,90 com 100 notas; fundador R$ 119,90 por 12 meses para as 10 primeiras lojas.

**Próximo passo**

Levar as perguntas de `docs/preco.md` à loja piloto. Incluir a RenaveAuto (integradora usada pelo Revendou) entre as candidatas de `docs/renave.md`.

## 09/12/2026 · Sessão 30 · Código de segurança do CRV criptografado

**Horas:** ≈ 0,5 h (ajustar com o tempo real)

**Bloco:** Estoque (dados do RENAVE). Aprovado na sessão: troca de coluna e descarte dos códigos em texto (só havia banco local, com dados fictícios).

**Feito**

- Migração `0013_encrypt_crv_security_code`: sai `crv_security_code` (texto), entra `crv_security_code_encrypted` (bytea). Os códigos antigos foram descartados (1 no banco local) e precisam ser digitados de novo.
- O código é criptografado com o mesmo `SecretBox` do certificado A1 e a mesma chave (`CERTIFICATE_ENCRYPTION_KEY`).
  - O contexto é a loja e a entrada de estoque: copiado para outra entrada ou loja, não abre.
  - O provider virou global (`CryptoModule`, `SECRET_BOX`).
  - `bytea` agora fica em `schema/columns.ts`.
- Leitura: o código só é decifrado para o dono. Para o vendedor, continua `null`, com `hasCrvSecurityCode`.
- A regra "só números" agora é conferida só no Zod: o banco não consegue conferir um valor cifrado.
- Teste novo no e2e de estoque: o banco guarda o código cifrado, ele só abre no contexto certo, e a edição substitui ou apaga o código.
- `pnpm check` passando (343 testes). Migração aplicada no banco local.

**Próximo passo**

Rotação de chave quando houver produção: o formato já tem um byte de versão.

## 09/12/2026 · Sessão 29 · Comparação de publicação

**Horas:** ≈ 0,5 h (ajustar com o tempo real)

**Bloco:** Base (publicação)

**Feito**

- `docs/publicacao.md`: exigências (PostgreSQL 18 por causa do `uuidv7()`, papel da API com RLS, Node sempre ligado, S3, São Paulo, domínio próprio), cinco opções com custo estimado e fontes.
- Descartados: Magalu Cloud DBaaS (só até o PostgreSQL 17), Render e Railway (sem São Paulo), Supabase, Azure.
- Recomendação: Fly.io em `gru` + Neon em `sa-east-1`, ~US$ 25–30/mês; alternativa com um fornecedor só: Fly.io + Managed Postgres, ~US$ 45/mês.

**Próximo passo**

Opção A decidida (Fly.io + Neon). Falta: teto de custo e domínio. Depois: conferir os itens de "Antes de contratar" e configurar a publicação.

## 09/12/2026 · Sessão 28 · Certificado digital A1

**Horas:** ≈ 2 h (ajustar com o tempo real)

**Bloco:** marco 2, cadastro fiscal (antecipado a pedido). Aprovados na sessão: tabela nova e dependência `node-forge`.

**Feito**

- Migração `0012_store_certificates`, com RLS. A tabela guarda:
  - titular, CNPJ, número de série, impressão digital SHA-256 e validade;
  - o `.pfx` e a senha criptografados (bytea, AES-256-GCM).
- Regras da tabela:
  - um certificado ativo por loja (índice único parcial);
  - ao desativar, o banco exige que o arquivo e a senha sejam apagados (check).
- `apps/api/src/crypto/secret-box.ts`:
  - AES-256-GCM com a chave em `CERTIFICATE_ENCRYPTION_KEY` (32 bytes em base64, fora do banco);
  - o "contexto" (loja e campo) entra como dado autenticado, então um segredo copiado para outra loja ou outro campo não abre;
  - a chave só é lida no envio, então a API sobe sem ela.
- `apps/api/src/stores/pfx.ts` (node-forge) abre o `.pfx` e escolhe o certificado que tem a chave privada.
  - CNPJ lido no otherName ICP-Brasil `2.16.76.1.3.3`, ou no fim do CN ("RAZÃO:CNPJ").
  - Conferido com arquivo do OpenSSL 3 (AES-256, MAC SHA-256) e com o formato antigo (`-legacy`).
- Rotas, só o dono (vendedor recebe 403):
  - `PUT /api/stores/current/certificate` (`{ fileBase64, password }`) recusa senha errada (400), arquivo inválido ou sem chave privada (400), vencido ou ainda não válido (422), CNPJ diferente do da empresa, sem CNPJ (e-CPF) ou empresa sem CNPJ (422);
  - o envio novo substitui o ativo;
  - `DELETE` remove.
- Resposta da API:
  - o arquivo e a senha nunca voltam;
  - `StoreFiscalResponse.certificate` traz o resumo, com `daysToExpire` pelo relógio do banco e `matchesStoreCnpj`.
- Lista "Para emitir nota fiscal":
  - `certificate` só é verdadeiro com certificado ativo, dentro da validade e do mesmo CNPJ;
  - `fiscal_status` é recalculado a cada alteração (dados fiscais ou certificado).
- A emissão (`InvoiceIssuanceService`) confere o certificado na hora, além do `fiscal_status`: um certificado que venceu depois bloqueia a emissão (422).
- Tela "Empresa", seção "Certificado digital (A1)":
  - resumo do certificado;
  - aviso a 30 dias do vencimento; vencido ou de outro CNPJ, aviso em vermelho;
  - envio do arquivo e da senha, troca e remoção (só o dono).
- Testes:
  - leitura do `.pfx`, com certificados fictícios gerados na hora em `apps/api/test/certificates.ts` (nenhum arquivo real no repositório);
  - ponta a ponta das rotas, incluindo criptografia no banco e isolamento entre lojas (RLS);
  - emissão com certificado vencido;
  - tela.
- `.env.example` com `CERTIFICATE_ENCRYPTION_KEY`. Chave local gerada no `.env` de desenvolvimento.
- `pnpm check` passando (342 testes).

**Atenção**

- Produção precisa de outra chave, guardada no provedor. Trocar a chave deixa os certificados já gravados ilegíveis: as lojas teriam que reenviar.
- Ainda não há rotação de chave (o formato já tem um byte de versão para isso).

**Próximo passo**

- Criptografar o código de segurança do CRV com o mesmo `SecretBox` (outra chave ou contexto próprio).
- Com o certificado real da loja piloto:
  - enviar o certificado à Focus NFe em homologação (`POST /v2/empresas`, `dry_run=1` primeiro);
  - fazer o `FocusNfeIssuer`.

## 09/12/2026 · Sessão 24 · Dados do RENAVE no estoque

**Horas:** ≈ 1,5 h (ajustar com o tempo real)

**Bloco:** Estoque (preparação para a integração com o RENAVE, depois da versão 1)

**Feito**

- Migração `0011_renave_documents`: colunas novas em `acquisitions`, todas opcionais, com checks no banco:
  - número do CRV e código de segurança (só dígitos, até 20);
  - forma e data/hora da assinatura do vendedor (`electronic` | `notarized`; hora do Brasil gravada em UTC);
  - identificação prévia ou vistoria, com protocolo e data.
- `packages/shared/src/renave-documents.ts`: schema (idempotente entre front e API) e `renaveChecklist` (o que falta para os arts. 15 e 18), calculado na leitura.
- API:
  - `documents` opcional na entrada por compra;
  - `PUT /api/stock/:id/documents` só do dono, bloqueado depois da venda (409);
  - datas no futuro → 422;
  - o vendedor não recebe o código de segurança, só `hasCrvSecurityCode`.
- Telas:
  - seção "Documentos para o RENAVE" na entrada por compra;
  - bloco "Dados para o RENAVE" no detalhe do estoque, com lista do que falta, código mascarado com "Mostrar" e formulário de edição.
- Testes: schema, API (6 casos, incluindo isolamento entre lojas e vendedor) e telas (6 casos). Conferido na conta de teste pela API: o dono vê o código e o vendedor não. Não deu para conferir no navegador (o navegador de testes estava em uso por outra sessão).

**Decisões**

- O código de segurança fica protegido por papel, sem log e com RLS; a criptografia entra junto com a do certificado A1 (uma gestão de chaves só).
- O tamanho do CRV e do código não é fixado: falta fonte oficial (conferir no manual da integradora).

**Próximo passo**

Conferir as telas no navegador. Depois: despesas fixas (lucro líquido) ou publicação.

## 09/12/2026 · Sessão 26 · Visual, entrega 3 de 3 (detalhes e formulários)

**Horas:** ≈ 1 h (ajustar com o tempo real)

Quase tudo em CSS compartilhado, para não mexer nos arquivos de estoque que a sessão do RENAVE acabou de alterar.

**Feito**

- Detalhes (`.details`): rótulos em letra normal (sem caixa alta), colunas de no mínimo 12rem (rótulos longos numa linha, chassi inteiro no desktop), valores em seminegrito; no celular, sempre 2 colunas.
- Zona de perigo: seção "Cancelar venda" com fundo e borda vermelhos e botão `button danger` (`sale-detail-page.tsx`).
- Formulários longos (`form.form-wide`: entrada por compra, venda, pessoa, veículo): botões Cancelar/Salvar presos ao pé da tela enquanto se preenche; no celular ocupam a largura toda.
- Cartões com menos espaço interno no celular.
- Prints conferidos com Chrome headless (a ferramenta de navegador travou).
- `pnpm check` passando (318 testes).

**Pendente**

Resolvidas na mesma data (sessão 27):

- Chassi no celular: `Detail` com `wide` em `stock-detail-page.tsx` ocupa a linha toda abaixo de 480px.
- RENAVE: linha e espaço entre a lista de pendências e o que vem depois (`.checklist + *`).
- Lista de vendas com ícone de carro/moto: `SaleResponse.vehicle.category` (só leitura, coluna já existia), conferido no e2e de vendas.
- Achado na revisão: a lista "Para emitir nota fiscal" (Empresa) mostrava dois marcadores (✓/○ em texto e a bolinha do CSS); ficou só a bolinha.
- `pnpm check` passando (318 testes).

**Próximo passo**

Revisar o visual com o dono da loja piloto. Depois, voltar à fila do marco 1 (publicação).

## 09/12/2026 · Sessão 25 · Visual, entrega 2 de 3 (painel e listas)

**Horas:** ≈ 1,5 h (ajustar com o tempo real)

**Feito**

- Painel: os 4 números do topo ficaram compactos (ícone ao lado do número); 2 colunas até 1000px e 2×2 no celular.
- Resultados: faturamento, lucro bruto, ticket médio e custo dos vendidos em destaque; compras, preparação, capital e lucro potencial num bloco "Compras e estoque" mais discreto. Grade de 4 → 2 colunas.
- Gráfico de 6 meses desenhado na largura real (`ResizeObserver` em `RevenueChart`): texto do eixo com 12px de verdade, altura entre 190 e 280px; em tela estreita o eixo mostra só o mês ("nov").
- Listas de estoque, veículos e "Em estoque agora": ícone de carro ou moto (`VehicleThumb`, `MotoIcon` novo); "Sem preço" quando não há preço anunciado; no celular o preço desce para baixo do texto.
- Abas de estoque e vendas com o total de cada situação (`useListTotals`, mesma chave de consulta da lista, então a aba aberta não repete requisição). O número é só visual (`aria-hidden`); o nome da aba não muda.
- Vendas ficaram sem ícone: a lista de vendas não traz o tipo do veículo e mudar a API não fazia parte desta entrega.
- `pnpm check` passando (318 testes).

**Próximo passo**

Entrega 3: telas de detalhe e formulários (rótulos menores sem caixa alta, grade que não espreme, zona de perigo para cancelar/excluir, barra de ações fixa nos formulários longos). Combinar antes com a sessão do RENAVE, que está mexendo em `stock-detail-page.tsx` e `stock-purchase-page.tsx`.

## 09/12/2026 · Sessão 24 · Visual, entrega 1 de 3 (estrutura)

**Horas:** ≈ 1 h (ajustar com o tempo real)

Revisão do visual a pedido, em 3 entregas: 1) estrutura, 2) painel e listas, 3) detalhes e formulários. Prints de antes em desktop, celular, claro e escuro.

**Feito**

- Barra de topo em todas as telas do app: "Loja / Seção" à esquerda (seção vinda do menu), selo de acesso à direita com borda (antes sumia no tema claro). Fundo de superfície com linha inferior; no celular continua com ☰ e marca.
- Conteúdo mais largo: tokens `--content-max` (1200px) e `--page-gutter`; a barra de topo alinha com as bordas do conteúdo até em tela ultrawide.
- Login/cadastro: em tela muito larga o formulário fica numa coluna de no máximo 760px e o título da marca cresce com a tela.
- Teste ajustado: o nome da loja aparece no menu e na barra de topo.
- Bloco: visual (fora dos blocos do marco 1). Sem dependência nova, sem mudança de dados.

**Pendente**

- ~~`pnpm check` falhava em `stock.test.tsx` (campo `documents` do trabalho do RENAVE).~~ Resolvido pela sessão do RENAVE; passa na entrega 2.

**Próximo passo**

Entrega 2: números do topo do painel compactos (2×2 no celular), faturamento e lucro em destaque, gráfico legível no celular, ícone carro/moto e contadores nas abas das listas.

## 01/12/2026 · Sessão 23 · Pesquisa RENAVE

**Horas:** ≈ 0,5 h (ajustar com o tempo real)

**Feito**

- `docs/renave.md`: leitura da Resolução Contran nº 1.026/2026 (texto oficial): RENAVE obrigatório para novos e usados, adesão pelo Credencia com e-CNPJ e CNAE de compra e venda, só via integradora autorizada, NF-e sincronizada em cada registro, dados exigidos por operação (CRV e código de segurança na venda, ATPV digital, identificação prévia ou vistoria), multa gravíssima e bloqueio de gravame sem RENAVE.
- Descoberta: sistemas de gestão de lojas não podem ser integradoras (Anexo, item 1.3.2.4); o caminho é integrar com uma integradora autorizada.
- `CLAUDE.md`: contexto do RENAVE atualizado.
- A loja piloto não aderiu ao RENAVE. O prazo venceu em ~28/09/2026 e não achei prorrogação publicada. Mapa do Serpro de 07/08/2026: RN "sem adesão" (confirmar com o Detran-RN). Seção "Situação da loja piloto" em `docs/renave.md`.
- Página de serviço do gov.br/Serpro lida: desatualizada (15/12/2025, modelo anterior à Res. 1.026).
- Circular Senatran 2/2026 (texto oficial): cronograma de fases até 20/11/2026, sem lista de integradoras. Comparação de integradoras (IntegraRenave, Renavix, Renave Fácil) e perguntas para mandar a elas, em `docs/renave.md`. Nenhuma prova autorização da Senatran pelas regras novas.

**Próximo passo**

A loja: falar com o contador ou o despachante e aderir pelo Credencia com uma integradora. NotaMotors: mandar as perguntas de `docs/renave.md` para IntegraRenave, Renavix e Renave Fácil e escolher a primeira que provar autorização, atender o RN e tiver API com ambiente de teste.

## 01/12/2026 · Sessão 22 · Resultados no painel

**Horas:** ≈ 1,5 h (ajustar com o tempo real)

Métricas estavam previstas para o marco 2; entraram agora a pedido.

**Decisões tomadas na sessão**

- Lucro **bruto** = preço de venda − (compra + preparação do veículo), antes de impostos, comissões e despesas fixas (que o sistema ainda não registra; financeiro fica para depois da versão 1).
- Só o dono vê os resultados (o vendedor recebe 403 e a tela nem pede).

**Feito**

- API `GET /api/dashboard/financial?period=month|last_month|last_90_days|year` (datas pelo relógio do banco em São Paulo; contas em NUMERIC no SQL, centavos só na saída): faturamento, custo dos vendidos, lucro bruto, ticket médio, compras (inclui trocas), despesas de preparação, capital em estoque, lucro potencial do estoque e série de 6 meses. Sem mudança no modelo de dados.
- Painel: seção **Resultados** (seletor de período pela URL `?periodo=`, 8 cartões em reais, margem em %) e gráfico de barras agrupadas (faturamento × lucro bruto, 6 meses) em SVG próprio: cores validadas para claro e escuro (azul/laranja), legenda, dica ao passar o mouse ao lado do mês e "Ver em tabela" para teclado e leitor de tela.
- Testes: 6 e2e (valores ao centavo, rascunho/cancelada não contam, períodos, vendedor 403, isolamento, login) e 1 de tela (valores, margem, troca de período; vendedor não pede os resultados).
- **Conferido no navegador** com a conta de teste (novembro): faturamento R$ 144.000, custo R$ 128.600, lucro bruto R$ 15.400 (10,7%), compras R$ 703.800, preparação R$ 7.320, tudo batendo com os dados. Ajustados: tamanho das letras do gráfico e posição da dica.

**Próximo passo**

Se quiser lucro líquido: cadastro de despesas fixas da loja (tabela nova, esquema antes). Fiscal: certificado A1 e respostas do contador.

## 01/12/2026 · Sessão 21 · Emissor fiscal (sem certificado)

**Horas:** ≈ 2 h (ajustar com o tempo real)

**Decisões tomadas na sessão**

- Interface `FiscalIssuer` (o "EmissorFiscal" do `CLAUDE.md`, nome em inglês) e esquema `invoice_issuances` aprovados.
- Pode emitir: assinatura `active` ou loja piloto liberada (`manual`). Teste grátis nunca emite.
- Ambiente fixo em homologação no código; produção bloqueada.

**Feito**

- `packages/fiscal`: `FiscalIssuer` (`issue`, `getStatus`, `parseWebhook`), `SaleInvoiceDraft` (emitente, destinatário, veículo, valor em centavos, códigos fiscais), `FiscalRules` + `PendingFiscalRules` (recusa até haver regra validada por contador), `FakeFiscalIssuer` (autoriza, rejeita, processa, falha de rede; mesma referência nunca gera duas notas).
- Migração `0010_invoice_issuances` (RLS): pedido de NF-e por venda com referência única, provedor, ambiente, status (`requested` → `processing` → `authorized`/`rejected`/`failed`), chave, número, série, retorno da SEFAZ. Um pedido ativo por venda (índice único parcial). Função `app_issuance_store_by_reference` (`SECURITY DEFINER`) para o webhook achar a loja pela referência exata.
- API: `InvoiceIssuanceService` (sem rota pública ainda). `request` confere acesso, venda confirmada, cadastro fiscal completo e regras validadas; grava o pedido numa transação e chama o provedor fora dela; em falha de rede reenvia com a mesma referência; pedidos simultâneos reaproveitam o mesmo. `applyWebhook` ignora aviso repetido ou atrasado. Por padrão: emissor falso + regras pendentes (toda emissão recusada).
- Critério provisório de seminovo (`indBemMovelUsado`): veículo com RENAVAM. A confirmar com o contador (item 2).
- Testes: 4 do pacote fiscal; 9 de integração (teste grátis bloqueado, cadastro e regras, venda não confirmada, autoriza uma vez, simultâneos, falha de rede, rejeição e nova tentativa, webhook repetido, isolamento); bloco no teste de RLS (inclui a função do webhook).

**Próximo passo**

Com certificado A1: `FocusNfeIssuer` (homologação) atrás da mesma interface, rota de webhook com segredo e tela "Emitir nota" na venda. Com o contador: regras do item 2 em tabela com vigência.

## 01/12/2026 · Sessão 20 · Teste de NF-e (preparação)

**Horas:** ≈ 1 h (ajustar com o tempo real)

**Decisões tomadas na sessão**

- Estado piloto: Rio Grande do Norte (Parelhas).
- Sem certificado A1 por enquanto: a sessão foi de pesquisa e comparação, sem emissão.

**Feito**

- `docs/api-fiscal.md`: comparação Focus NFe × NFE.io (ambientes, emissão, duplicidade, webhook, certificado, bem móvel usado, IBS/CBS, preço), com fontes. Recomendação: Focus NFe.
- Achados: as duas exigem A1 até em homologação; NF-e do RN é autorizada pela SVRS; o grupo `veicProd` é para veículo 0 km (seminovo usa `indBemMovelUsado`); a NFE.io não tem chave de idempotência.
- `docs/pendencias-contador.md`: item 2 (como descrever o seminovo na NF-e, natureza da operação, CFOP e ICMS no RN).
- `CLAUDE.md`: estado piloto e API fiscal recomendada.

**Próximo passo**

Interface `EmissorFiscal` com emissor falso para testes e desenho da tabela de emissões (uma por venda), sem códigos fiscais. Mudança no modelo de dados: mostrar o esquema antes.

## 30/11/2026 · Sessão 19 · Visual do frontend

**Horas:** ≈ 2 h (ajustar com o tempo real)

**Decisões tomadas na sessão**

- Direção visual "Painel profissional" (escolhida entre três propostas); fonte Inter instalada no projeto (`@fontsource/inter`, dependência aprovada; sem chamar o Google Fonts). Ícones SVG próprios, sem biblioteca.
- Plano salvo em `.claude/plan/frontend-redesign.md`.

**Feito**

- `styles.css` reescrito: tokens claro/escuro (superfícies, marca, situações, menu), sombras, raios, foco visível, transições curtas (desligadas com `prefers-reduced-motion`).
- `components/icons.tsx`: ícones de traço e a marca (logo).
- `AppLayout`: menu lateral escuro e fixo com ícones, loja, usuário (avatar com iniciais e papel) e Sair; no celular, gaveta com ☰ (fecha ao navegar, ao tocar fora e com Esc; fechada fica fora do Tab); selo do teste grátis no topo.
- `AuthLayout`: tela dividida com painel da marca (some no celular).
- Componentes: botões, campos, escolhas em pílula, busca com ícone, filtros em pílula, listas com seta, selos coloridos por situação (verde, âmbar, cinza), estados vazios com ícone, detalhes com rótulos, totais em caixa, linha do tempo no histórico, seletor com busca.
- Painel inicial: números (em estoque, reservados, vendas em rascunho, vendas confirmadas) com a API existente, atalhos (entrada por compra só para o dono) e veículos em estoque. Aviso de cadastro fiscal só para o dono.
- Testes: 2 de tela do painel; nenhum teste antigo precisou mudar (nomes acessíveis mantidos).
- **Conferido no navegador** (cópia em portas 3100/5180): login, painel, detalhe do estoque, entrada por compra em tema escuro, estoque e gaveta no celular. Corrigidos na revisão: sombra da gaveta vazando, selo do teste quebrando linha, traço da linha do tempo, detalhes em uma coluna só no celular.

**Próximo passo**

Publicação (provedor e custo) ou teste de NF-e (se houver certificado A1).

## 30/11/2026 · Sessão 18 · Equipe (telas) e visão do vendedor

**Horas:** ≈ 2 h (ajustar com o tempo real)

**Decisão tomada na sessão**

- Vendedor (papel `seller`) vê só o valor do veículo (preço anunciado e preço de venda). Valor de compra, custos de preparação, custo total e margem ficam só para o dono.
- Consequência escolhida (fácil de inverter): entrada por compra e custos de preparação passam a ser só do dono (403 para vendedor), porque quem lança esses valores os vê.

**Feito**

- API: o servidor esconde do vendedor `acquisition.amount`, `presumedCreditAmount`, `preparationTotal`, `totalCost` e a lista de custos (estoque e venda); `requireOwner` em entrada por compra e custos. Reservar e vender continuam liberados para o vendedor.
- Front:
  - Tela **Equipe** (menu): pessoas (dono vê e-mails), convidar por e-mail com link para copiar (aparece uma vez), cancelar convite, remover da equipe com confirmação (não remove a si mesmo). Vendedor vê só a lista.
  - Página do link `/convite/:token`: loja, e-mail e situação; criar conta (nome e senha) e entrar; convite usado, vencido, cancelado ou inexistente explicados; quem já está logado precisa sair antes (sem sair da página).
  - Venda: campo **Vendido por** com as pessoas ativas da equipe (vazio = quem está logado).
  - Vendedor: sem botão de entrada por compra, sem valor da compra, sem seção de custos, sem custo e margem na venda.
- Testes: 1 e2e da visão do vendedor no estoque (+ checagem na venda), helper `invitedSeller`, 14 de tela (equipe, convite, visão do vendedor, vendido por).
- **Conferido no navegador** (cópia em portas 3100/5180, porque a API já aberta na 3000 estava desatualizada): dono convida → link → conta criada → vendedor no app sem custos → dono remove → vendedor cai no login com "Seu acesso a esta loja foi removido".

**Próximo passo**

Marco 1 completo exceto a publicação. Opções: publicação (provedor e custo), teste de NF-e (se houver certificado A1). Perto de 28/12/2026, comparar horas previstas e reais.

## 30/11/2026 · Sessão 17 · Equipe (convites)

**Horas:** ≈ 2 h (ajustar com o tempo real)

**Feito**

- Esquema aprovado (migração `0009_team`):
  - `store_invites` (RLS): e-mail, papel (`seller`), hash SHA-256 do token (o token só existe no link), validade de 7 dias pelo relógio do banco, aceito/revogado. Um convite pendente por e-mail na loja.
  - Função `app_invite_by_token(hash)` (`SECURITY DEFINER`, escrita à mão): quem abre o link ainda não tem loja no contexto; a função só devolve o convite pelo hash exato.
  - `memberships.deactivated_at`: remover da equipe desativa o vínculo (vendas antigas continuam apontando para ele).
- `packages/shared`: `team.ts` (convite, aceite, respostas); campos de nome, e-mail e senha do cadastro exportados para reuso.
- API:
  - `GET /api/team` (dono vê e-mails e convites pendentes; vendedor vê só nomes e papéis), `POST /api/team/invites` (token devolvido uma vez), `DELETE /api/team/invites/:id`, `POST /api/team/members/:userId/deactivate` (só o dono; não remove a si mesmo; encerra as sessões da pessoa).
  - Públicas: `GET /api/invites/:token` (loja, e-mail e situação) e `POST /api/invites/:token/accept` (cria conta + vínculo + sessão numa transação; dois cliques não criam duas contas).
  - Convite vencido para o mesmo e-mail é revogado sozinho ao convidar de novo.
  - E-mail que já tem conta → 409 (uma loja por pessoa no marco 1).
  - Sessão e login ignoram vínculo desativado ("Seu acesso a esta loja foi removido"); venda nova não aceita vendedor removido.
- Testes: 2 de schema, 12 e2e (convite, link, aceite único, cliques simultâneos, e-mail com conta, pendente único, revogado, vencido, visão do vendedor, remoção, vendedor removido na venda, isolamento e RLS da função), bloco no teste de RLS.

**Decisões tomadas na sessão**

- Link de convite sem envio automático de e-mail (provedor ainda não escolhido).
- Uma loja por pessoa no marco 1; só vendedores são convidados; sem limite de vendedores por enquanto.

**Em aberto (perguntar)**

- Vendedor (papel `seller`) deve ver valor de compra, custos e margem? Hoje vê.

**Próximo passo (sessão 18)**

Telas: **Equipe** (convidar, copiar link, cancelar convite, remover), página do link `/convite/:token` (criar conta) e campo **Quem vendeu** na venda.

## 30/11/2026 · Sessão 16 · Bloco Vendas

**Horas:** ≈ 2 h (ajustar com o tempo real)

Com isso o bloco Vendas fica completo, e o marco 1 (estoque e vendas, sem nota) fica pronto exceto a publicação.

**Feito**

- Front:
  - Menu **Vendas** e cartão no painel; botão **Vender** no detalhe do estoque (disponível ou reservado).
  - Lista com filtros (Em aberto, Rascunhos, Confirmadas, Canceladas, Todas), busca por veículo ou comprador e paginação.
  - **Nova venda**: veículo vindo do estoque (`?entrada=`) ou escolhido por busca; preço sugerido pelo preço anunciado; comprador por busca; pagamentos dinâmicos; troca com veículo novo (mesmos campos do cadastro) ou já cadastrado, e km; soma dos pagamentos ao vivo (faltam/sobram).
  - Avisos: preço abaixo do custo total, veículo reservado para outra pessoa, soma diferente do preço.
  - Detalhe: resumo com custo total e margem; pagamentos (troca com link para o estoque depois de confirmar); rascunho com confirmar, editar (troca volta pelo id do veículo, sem `stockEntryId` no corpo) e descartar com motivo; confirmada com chave da nota externa e cancelar (só o dono; com troca, explica que não dá).
- Testes: 14 de tela.
- **Conferido no navegador:** venda do Gol com Fiat Uno na troca (R$ 20.000) + Pix (R$ 32.900) → rascunho → confirmar → Gol vendido e Uno disponível no estoque. Ajustes visuais: espaço abaixo da soma dos pagamentos e linha dupla antes dos totais.

**Observação**

- Ao testar, já havia uma API rodando na porta 3000 (PID 260037) que não foi iniciada nesta sessão; foi usada sem ser encerrada.

**Em aberto (perguntar)**

- Vendedor (papel `seller`) deve ver valor de compra, custos e margem? Hoje vê, inclusive a margem na tela da venda.
- "Quem vendeu" não tem campo na tela (vai o usuário logado); a API já aceita outro membro da loja. Precisa de lista da equipe (convite de equipe ainda não existe).

**Próximo passo**

Marco 1 pronto exceto a publicação. Opções: (a) publicação (escolher provedor e custo); (b) responder à pergunta do papel vendedor e aplicar; (c) teste de NF-e se houver certificado A1; (d) convite de equipe (vendedores). Perto de 28/12/2026, comparar horas previstas e reais.

## 30/11/2026 · Sessão 15 · Bloco Vendas

**Horas:** ≈ 1,5 h (ajustar com o tempo real)

Sem mudança de esquema: as colunas da troca já existiam desde a `0008`.

**Feito**

- `packages/shared`: pagamento `trade_in` com `tradeIn` (veículo já cadastrado por id ou novo, mais km); dados de troca descartados nas outras formas; resposta do pagamento traz o veículo, o km e a entrada criada.
- API:
  - Rascunho: veículo novo da troca é cadastrado na hora (chassi repetido → 409); já cadastrado precisa ser da loja, não pode ser o próprio veículo vendido, nem estar no estoque, nem aparecer duas vezes (422).
  - Edição do rascunho mantém a troca pelo id do veículo (a tela deve mandar `vehicleId` ao reabrir).
  - Confirmação: para cada troca, nova entrada de estoque (disponível, data da venda, km informado) + `acquisition` `trade_in` com o comprador como vendedor e cópia do tipo fiscal dele + evento "Recebido na troca"; o pagamento aponta para a compra criada. Comprador PJ sem regime → 422 só quando há troca. Veículo da troca que entrou no estoque depois do rascunho → 409.
  - Veículo que a loja já vendeu pode voltar na troca (nova entrada).
- Testes: 3 de schema, 8 e2e de troca (rascunho, confirmação com a compra criada, edição, recusas, PJ sem regime, conflito na confirmação, carro que volta, cancelamento bloqueado).

**Observação**

- Se o vendedor tirar a troca do rascunho, o veículo cadastrado para ela continua no cadastro de veículos (sem exclusão, como os demais cadastros).

**Próximo passo (sessão 16)**

Telas de vendas: lista (filtros e busca), nova venda a partir do estoque (comprador, preço, pagamentos, troca), detalhe com confirmar, cancelar e nota externa; avisos de venda abaixo do custo e de veículo reservado para outra pessoa.

## 30/11/2026 · Sessão 14 · Bloco Vendas

**Horas:** ≈ 2 h (ajustar com o tempo real)

**Feito**

- Esquema aprovado (migração `0008_sales`, RLS nas duas tabelas):
  - `sales`: entrada de estoque, comprador, quem vendeu (`salesperson_user_id`, FK composta para `memberships`: o banco garante que é da loja), status (`draft`, `confirmed`, `cancelled`), data, preço, `external_invoice_key`, datas de confirmação/cancelamento e motivo. Uma venda em aberto (rascunho ou confirmada) por entrada (índice único parcial).
  - `sale_payments`: forma (`pix`, `cash`, `financing`, `card`, `transfer`, `trade_in`), valor, observação; colunas da troca (veículo, km, compra criada) com check, ainda sem uso na API.
- `packages/shared`: `sales.ts` (schemas de rascunho, edição, cancelamento e nota externa; troca ainda não aceita no rascunho).
- API:
  - `POST /api/sales` (rascunho; não muda o estoque), `PUT /api/sales/:id` (só rascunho; pagamentos substituídos), `GET /api/sales` (padrão: em aberto; filtros e busca por veículo ou comprador), `GET /api/sales/:id`.
  - `POST /api/sales/:id/confirm`: venda e entrada travadas (`FOR UPDATE`); comprador com CPF/CNPJ; soma dos pagamentos = preço (mensagem com os dois valores); entrada → `sold`, reserva limpa, evento "Venda confirmada".
  - `POST /api/sales/:id/cancel` (motivo obrigatório): rascunho, qualquer um; confirmada, só o dono (403 para vendedor), veículo volta a `available` com evento; com troca, 409 (decidido para o marco 1).
  - `PUT /api/sales/:id/invoice`: chave da nota externa, só em venda confirmada.
- Testes: 4 de schema, 15 e2e (rascunho, uma venda em aberto, edição, confirmação com reserva, soma e documento, confirmação simultânea, descarte, cancelamento só do dono, vendedor registrado, vendedor de fora, nota externa, validação, lista, isolamento), bloco no teste de RLS (inclui FK de quem vendeu).

**Decisões tomadas na sessão**

- Só o dono cancela venda confirmada; venda confirmada com troca não é cancelada no marco 1 (pendência para o contador: nota de devolução).
- Venda abaixo do custo e de veículo reservado para outra pessoa: permitidas, com aviso na tela.

**Próximo passo (sessão 15)**

Troca na venda: pagamento `trade_in` no rascunho com veículo (novo ou cadastrado) e km; na confirmação, cria entrada de estoque + `acquisition` (`trade_in`, comprador como vendedor, cópia do tipo fiscal) e evento. Depois, telas de vendas (sessão 16).

## 30/11/2026 · Sessão 13 · Bloco Estoque

**Horas:** ≈ 1,5 h (ajustar com o tempo real)

Com isso o bloco Estoque fica completo (entrada por compra, reserva, custos e telas).

**Feito**

- Tabela `preparation_costs` aprovada (migração `0007`, com RLS): categoria (`mechanical`, `bodywork`, `cleaning`, `parts`, `documentation`, `other`), descrição, valor, data, fornecedor opcional (FK composta para `parties`). Pertence à entrada de estoque, não ao veículo.
- Custo total calculado na leitura (nunca gravado): `preparationTotal` e `totalCost` na lista e no detalhe do estoque.
- API: `POST /api/stock/:id/costs`, `PUT` e `DELETE /api/stock/:id/costs/:costId`; devolvem o detalhe atualizado. Entrada travada com `FOR UPDATE`; depois de vendida, 409 ("Veículo vendido: os custos não podem mais ser alterados"). 422 para data no futuro ou fornecedor de outra loja. Exclusão apaga de verdade (decidido).
- Front: seção **Custos de preparação** no detalhe: lista, adicionar, editar (valores preenchidos), excluir com confirmação; totais (compra, preparação, custo total) e margem pelo preço anunciado; tudo some quando vendido.
- Testes: 2 de schema, 6 e2e (totais, editar/excluir, validação, vendido, isolamento, custo de outra entrada), bloco no teste de RLS, 6 de tela.
- **Conferido no navegador:** liberar reserva (pendente da sessão 12), adicionar custo, totais e margem.

**Decisões tomadas na sessão**

- Custos editáveis e excluíveis só enquanto a entrada não foi vendida; sem histórico de alterações dos custos.
- Por enquanto dono e vendedor veem e lançam custos (restringir depois com `requireOwner`, se decidido).

**Em aberto (perguntar)**

- Vendedor (papel `seller`) deve ver valor de compra, custos e margem? Hoje vê.

**Próximo passo (sessão 14)**

Bloco **Vendas**: `sales` (rascunho, confirmada, cancelada; no máximo uma confirmada por entrada) e `sale_payments` (formas de pagamento; troca cria uma nova `acquisition`). Mostrar o esquema antes da migração. Comparar horas previstas e reais perto de 28/12/2026.

## 30/11/2026 · Sessão 12 · Bloco Estoque

**Horas:** ≈ 2 h (ajustar com o tempo real)

**Feito**

- API: `POST /api/stock/:id/reserve` (pessoa da loja, prazo e observação opcionais) e `POST /api/stock/:id/release` (corpo opcional). Troca de status só se o status atual for o esperado (duas reservas ao mesmo tempo: só uma vale), com evento no histórico na mesma transação. 409 para reservar o que não está disponível ou liberar o que não está reservado; 422 para pessoa de outra loja ou prazo no passado (dia de hoje em São Paulo pelo relógio do banco).
- Front:
  - Menu **Estoque** e cartão no painel.
  - Lista com filtros (Em estoque, Disponíveis, Reservados, Vendidos, Todos), busca e paginação pela URL; mostra situação, placa, data de entrada, reserva e preço anunciado.
  - **Entrada por compra**: vendedor escolhido por busca, veículo novo (mesmos campos do cadastro) ou já cadastrado (busca), valores digitados em reais, nota de entrada opcional; erros 409 e 422 aparecem no campo certo.
  - Detalhe: veículo, compra (tipo fiscal do vendedor na data, nota, crédito presumido "não calculado"), reservar/liberar e histórico.
  - Componentes novos: `SearchPicker` (busca com espera de 250 ms), `VehicleFields` (reaproveitado no cadastro de veículo), `format.ts` (datas, km, chave da NF-e).
  - `applyServerErrors` também distribui `fields` do 422.
  - CSS: campos de data com a mesma altura dos de texto; campo sem dica não estica na grade.
- Testes: 1 de schema de reserva, 5 e2e de reserva (inclusive concorrência e isolamento), 11 de tela.
- **Conferido no navegador** (Chrome, conta de teste com dados fictícios): entrada por compra com veículo novo → detalhe → reserva → lista; largura de celular.

**Não verificado**

- Liberar reserva pelo navegador (coberto por testes de tela e e2e).

**Em aberto (perguntar)**

- Vendedor (papel `seller`) deve ver o valor de compra e o custo do veículo? Hoje vê.

**Próximo passo (sessão 13)**

Custos de preparação (`preparation_costs`): descrição, valor, data, fornecedor opcional; custo total do veículo (compra + preparação) no detalhe. Mostrar o esquema antes da migração.

## 30/11/2026 · Sessão 11 · Bloco Estoque

**Horas:** ≈ 2 h (ajustar com o tempo real)

**Feito**

- Esquema aprovado (migração `0006_stock`, RLS nas três tabelas na mesma migração):
  - `stock_entries`: status (`available`, `reserved`, `sold`), data e km de entrada, `asking_price` (preço anunciado, novo), reserva (pessoa e prazo, só quando reservado). Uma entrada aberta por veículo (índice único parcial); vendido pode voltar ao estoque numa entrada nova.
  - `acquisitions`: compra ou troca, uma por entrada; vendedor + cópia do tipo fiscal (`person`, `mei`, `company_simples`, `company_regular`); data, valor, nota de entrada (chave, número, série, emitente); `presumed_credit_amount` nulo e `presumed_credit_validated` falso. Arquivo da nota aguarda S3.
  - `status_events`: histórico; a API só tem `INSERT`/`SELECT` (sem `UPDATE`/`DELETE`).
  - FKs compostas `(store_id, id)` para veículo, vendedor e reserva.
- `packages/shared`: `Money` (centavos inteiros; conversão de/para NUMERIC por texto; `parseBrl`, `formatBrl`), chave de acesso da NF-e (dígito verificador conferido com o exemplo do Manual de Orientação do Contribuinte), `sellerFiscalType`, `stockPurchaseInputSchema` (aceita valor digitado em reais ou centavos, idempotente entre front e API).
- API: `POST /api/stock/purchases` (numa transação: veículo novo ou existente, entrada, compra e primeiro evento), `GET /api/stock` (padrão: em estoque; filtros `available`, `reserved`, `sold`, `all`; busca pelo veículo), `GET /api/stock/:id` (com histórico).
  - 422 no campo certo: vendedor sem CPF/CNPJ, PJ sem regime, vendedor ou veículo de outra loja, datas no futuro (dia de hoje em São Paulo pelo relógio do banco).
  - 409: veículo já no estoque; chassi/RENAVAM repetido ao cadastrar junto.
- Busca e conversão de veículo extraídas (`vehicleSearchFilter`, `toVehicleResponse`) para o estoque reaproveitar.
- Testes: 4 de dinheiro, 2 da chave NF-e, 7 do schema de compra, 13 e2e (inclusive isolamento e histórico imutável), bloco novo no teste de RLS (inclui FK composta impedindo usar veículo de outra loja).

**Em aberto (perguntar)**

- Vendedor (papel `seller`) deve ver o valor de compra e o custo do veículo? Hoje vê.

**Próximo passo (sessão 12)**

Telas do estoque: lista com filtro de status e busca, entrada por compra (escolher vendedor e veículo existente ou cadastrar junto), detalhe com histórico. Reservar e liberar reserva (API + tela, com evento no histórico). Ajustar `applyServerErrors` para mostrar `fields` também no 422.

## 30/11/2026 · Sessão 10 · Bloco Cadastros

**Horas:** ≈ 1,5 h (ajustar com o tempo real)

Com isso o bloco Cadastros fica completo (empresa, pessoas e veículos).

**Feito**

- Tabela `vehicles` aprovada (migração `0005_vehicles`, com RLS na mesma migração): categoria (`car`, `motorcycle`), chassi obrigatório de 17 caracteres (sem I, O e Q) e único por loja, RENAVAM e placa opcionais (0 km), RENAVAM único por loja, marca, modelo, versão, anos (modelo = fabricação ou o seguinte), cor, combustível (`flex`, `gasoline`, `ethanol`, `diesel`, `electric`, `hybrid`, `other`). Sem exclusão. Status e km ficam para `stock_entries`.
- `packages/shared`: `renavam.ts` (dígito verificador; números antigos de 9 dígitos completados com zeros), `vehicleInputSchema` (normaliza chassi, placa antiga/Mercosul e RENAVAM; anos aceitam texto ou número).
- API: `GET /api/vehicles` (busca por marca/modelo/versão, início da placa ou do RENAVAM e qualquer parte do chassi; curingas literais; 20 por página, mais recentes primeiro), `GET /api/vehicles/:id`, `POST`, `PUT`. Chassi ou RENAVAM repetido → 409 com mensagem própria; id inválido ou de outra loja → 404. Dono e vendedor podem cadastrar.
- `likeLiteral` movido para `apps/api/src/common/like.ts` (usado por pessoas e veículos).
- Front: menu **Veículos**, lista com busca e paginação pela URL, formulário de novo/editar veículo; 409 aparece no campo certo (chassi ou RENAVAM).
- Testes: 3 de RENAVAM, 6 do schema, 10 e2e (inclusive isolamento: loja B não lista, não lê e não altera veículos da loja A), bloco novo no teste modelo de RLS, 8 de tela.
- O container do Postgres estava parado; `docker compose up -d --wait` resolve.

**Decisões tomadas na sessão**

- Chassi exigido com 17 caracteres; afrouxar se aparecer veículo antigo com chassi curto.
- Combustível e categoria com lista própria; o mapeamento para os códigos da NF-e (tabela do Denatran) fica para o marco 2.

**Não verificado**

- Aparência das telas de veículos no navegador (só testes de tela e e2e).

**Próximo passo (sessão 11)**

Pela ordem do `CLAUDE.md`: teste de NF-e em homologação depende do certificado A1 (ainda sem definição), então desce na fila. Começar o bloco **Estoque**: `stock_entries`, `acquisitions` (compra com vendedor, cópia do tipo fiscal, valor e nota de entrada) e `status_events`. Mostrar o esquema antes da migração.

## 27/11/2026 · Sessão 9 · Bloco Cadastros

**Horas:** ≈ 1,5 h (ajustar com o tempo real)

**Feito**

- Tabela `parties` aprovada (migração `0004_parties`, com RLS na mesma migração).
- `packages/shared`: validação de CPF; `partyInputSchema` (documento validado conforme PF/PJ, campos de PJ limpos em PF, regime limpo para MEI, vazios viram `null`, CEP e IBGE só números).
- API: `GET /api/parties` (busca por nome, nome fantasia ou início do CPF/CNPJ; curingas digitados são literais; 20 por página), `GET /api/parties/:id`, `POST /api/parties`, `PUT /api/parties/:id`. Documento repetido na loja → 409; id inválido ou de outra loja → 404. Dono e vendedor podem cadastrar.
- Front: menu **Pessoas**, lista com busca e paginação pela URL, formulário de nova/editar pessoa que muda conforme PF/PJ/MEI.
- Testes: 3 de CPF, 5 do schema, 11 e2e (inclusive isolamento: loja B não lista, não lê e não altera pessoas da loja A), 1 bloco novo no teste modelo de RLS, 9 de tela.

**Próximo passo (sessão 10)**

Cadastro de veículos (`vehicles`): chassi (17 caracteres), RENAVAM (11 dígitos com dígito verificador), placa (antiga e Mercosul), marca, modelo, versão, anos, cor, combustível, categoria. Chassi único por loja. Mostrar o esquema antes da migração.

## 27/11/2026 · Sessão 8 · Bloco Cadastros

**Horas:** ≈ 1,5 h (ajustar com o tempo real)

A publicação (fim do bloco Base) ficou para depois: depende da escolha de provedor e custo.

**Feito**

- `packages/shared/src/cnpj.ts`: normalização, dígito verificador do CNPJ alfanumérico e numérico (conferido com `11.222.333/0001-81` e com o exemplo da Receita `12.ABC.345/01DE-35`), rejeição de sequências repetidas, formatação.
- `storeFiscalInputSchema`: CNPJ, IE (só formato genérico), UF (27), regime e data de início, mensagens em português.
- API: `GET /api/stores/current/fiscal` e `PUT /api/stores/current/fiscal` (só o dono; vendedor recebe 403). Troca de regime encerra o período atual na data do novo, numa transação; mesmo regime não cria período; troca não pode começar antes do regime atual. CNPJ repetido em outra loja → 409.
- Lista "Para emitir nota fiscal" (CNPJ, IE, regime, certificado digital). `fiscal_status` continua `incomplete` até haver certificado (marco 2).
- Front: navegação Início/Empresa, tela **Dados da empresa** com formulário (só leitura para vendedor), lista de pendências e link no aviso do painel.
- Testes: 5 de CNPJ, 10 e2e (vazio, salvar e normalizar, histórico de regime, mesmo regime, data anterior, dígito inválido, CNPJ repetido, vendedor 403, não mexe em outra loja, exige login), 5 de tela.
- Pendência registrada: regra da IE por UF (`docs/pendencias-contador.md`, item 1).

**Próximo passo (sessão 9)**

Cadastro de pessoas (`parties`): clientes e fornecedores na mesma tabela (PF/PJ, CPF/CNPJ, IE, MEI, contato, endereço), com RLS e teste de isolamento. Mostrar o esquema antes da migração.

## 27/11/2026 · Sessão 7 · Bloco Base

**Horas:** ≈ 1,5 h (ajustar com o tempo real)

**Feito**

- Dependências aprovadas no front: `react-router` 8, `@tanstack/react-query`, `react-hook-form`, `@hookform/resolvers` 7, `zod`.
- Rotas: `/` → `/login`; `/cadastro`, `/login` (só visitante); `/app` (exige acesso liberado); `/checkout` (exige login); 404.
- Formulários de cadastro e login com os mesmos schemas Zod da API; erros do servidor no campo certo (e-mail repetido no campo e-mail, senha errada no topo).
- Dashboard inicial: loja, usuário, aviso "Teste grátis: N dias restantes" (singular para 1), aviso de cadastro fiscal incompleto, cartões de Estoque e Vendas "em breve", botão Sair.
- Checkout provisório: motivo do bloqueio, aviso de que os dados continuam guardados, "assinatura online em breve".
- Mensagens de bloqueio movidas para `packages/shared` (`ACCESS_BLOCK_MESSAGES`), usadas pela API e pela tela.
- Correção encontrada pelos testes: campo vazio agora diz "Informe seu nome/e-mail/senha/nome da loja" em vez de "muito curto".
- 13 testes de tela: proteção de rotas (sem sessão, teste ativo, teste vencido, 402 no meio do uso, logado abrindo /login, raiz), cadastro (validação sem chamar a API, sucesso com e-mail normalizado, e-mail repetido), login (erro genérico, teste vencido → checkout), logout.
- Fluxo real pelo proxy do Vite (`pnpm dev`): cadastro 201 → `/auth/me` em teste com 14 dias → `/stores/current` 200 → teste vencido → 402 e `/auth/me` bloqueado.

**Não verificado**

- Aparência das telas no navegador (testado só pelos testes de tela e pela API). Abrir http://localhost:5173 e conferir.

**Próximo passo (sessão 8)**

Fechar o bloco Base com a publicação: escolher onde hospedar API, front e Postgres (região São Paulo), variáveis de ambiente, papel `notamotors_app` em produção, migrações no deploy, HTTPS e rate limit no cadastro e no login. Decisão do responsável: provedor e custo.

## 27/11/2026 · Sessão 6 · Bloco Base

**Horas:** ≈ 1 h (ajustar com o tempo real)

**Feito**

- `packages/shared/src/access.ts`: `AccessInfo` (situação, liberado, motivo, fim do teste, dias restantes), erro `ACCESS_BLOCKED`, `CurrentStoreResponse`.
- `computeAccess()` (função pura): liberação manual → liberado; `active` só com período vigente (sem data de fim, bloqueia); `trialing` até `trial_ends_at`; `past_due` e `canceled` bloqueiam. O horário vem sempre do `now()` do banco.
- `AccessGuard` global depois do `SessionGuard`; bloqueio responde 402 com código, motivo e mensagem em português. `@AllowBlocked()` em `/auth/me` e `/auth/logout`.
- `/auth/me` e `/auth/login` devolvem `access`.
- Primeira rota do dashboard: `GET /api/stores/current` (sob RLS).
- Testes: 9 da regra pura (inclusive bordas: termina exatamente agora, menos de 1 dia, ativa sem data de fim) e 9 e2e — os obrigatórios **teste ativo, teste vencido, assinatura ativa, liberação manual** — mais dados mantidos após o bloqueio, recálculo a cada requisição, 401 antes do 402 e relógio do cliente ignorado.
- Teste de mutação: sem o `AccessGuard`, 5 testes falham (confirmado e revertido).

**Decisão pendente**

- Pagamento atrasado (`past_due`): hoje bloqueia na hora. Definir carência junto com o gateway (marco 2).
- Loja piloto (`manual_grant`) poderá emitir nota no marco 2? A regra atual diz "assinatura ativa e cadastro fiscal completo".

**Próximo passo (sessão 7)**

Front: telas de cadastro e login, rota `/app` protegida (redireciona para `/login` sem sessão e para `/checkout` quando bloqueada), dias restantes do teste vindos do servidor. Dependências a aprovar: `react-router`, `@tanstack/react-query`, `react-hook-form` (+ `@hookform/resolvers`) — já previstas no stack.

## 27/11/2026 · Sessão 5 · Bloco Base

**Horas:** ≈ 1 h (ajustar com o tempo real)

**Feito**

- Papel `notamotors_app` para a API (sem superusuário, sem `bypassrls`, não é dono das tabelas); `notamotors` fica para migrações. `.env` com `DATABASE_URL` e `DATABASE_ADMIN_URL` (e as versões `_TEST`).
- Migração `0003_row_level_security` (escrita à mão): privilégios da API, privilégios padrão para tabelas futuras, funções `app_current_store_id()`/`app_current_user_id()`, RLS e políticas em `stores`, `subscriptions`, `store_tax_regimes` e `memberships`.
- `withTenant()`/`setTenant()` em `apps/api/src/db/tenant.ts`: contexto da loja por transação (`set_config(..., true)`).
- Cadastro, login, `/auth/me` e validação de sessão passaram a rodar sob o RLS.
- Teste modelo `src/db/tenant-isolation.test.ts` (9 testes) com o papel da API: papel sem privilégios, falha fechada sem contexto, leitura só da própria loja, nem por id, sem alterar/apagar/gravar na outra loja, sem se incluir em outra loja, contexto não vaza entre transações do pool, sem alterar o esquema.
- Teste de mutação: com o RLS de `subscriptions` desligado, 4 testes falham (confirmado e revertido).
- Servidor compilado testado com o papel sem privilégios: cadastro e `/auth/me` funcionando.

**Próximo passo (sessão 6)**

Trava de acesso: guard global que calcula a situação (em teste, assinante, liberação manual, teste vencido) a cada requisição pelo relógio do banco; rotas do dashboard bloqueadas com teste vencido; `/auth/me` informa a situação e os dias restantes. Testes obrigatórios: teste ativo, teste vencido, assinatura ativa, liberação manual.

## 27/11/2026 · Sessão 4 · Bloco Base

**Horas:** ≈ 1 h (ajustar com o tempo real)

**Feito**

- Tabela `sessions` (migração `0002_sessions`), aprovada: token aleatório de 32 bytes no cookie, só o hash SHA-256 no banco, validade de 30 dias pelo relógio do banco, revogação por `revoked_at`.
- `SessionGuard` global, fechado por padrão; `@Public()` em cadastro, login e status; `@CurrentAuth()` para as rotas.
- `POST /api/auth/login` (200 + cookie), `POST /api/auth/logout` (204, revoga no servidor e apaga o cookie), `GET /api/auth/me`.
- O cadastro já abre sessão (`/cadastro` → `/app`).
- Login: mesma mensagem e mesmo tempo de resposta para senha errada e e-mail inexistente.
- Cookie `nm_session`: httpOnly, SameSite=Lax, Path=/, Secure em produção; lido sem dependência nova (só `@types/express` em dev).
- Helper de testes `test/http.ts` (API real em porta livre + cliente que guarda cookie).
- 9 testes e2e novos: cadastro já logado, login com e-mail em outra caixa, atributos do cookie, erro igual para senha errada e e-mail inexistente, rota protegida sem sessão, token inventado, status público, token guardado só como hash, logout com reaproveitamento do cookie antigo, sessão vencida.

**Pendências de segurança (antes de publicar)**

- Limite de tentativas no cadastro e no login (rate limit).
- Limpeza periódica de sessões vencidas ou revogadas.

**Próximo passo (sessão 5)**

RLS e teste de isolamento entre lojas: papel de banco sem privilégio para a API, `app.store_id` definido por transação a partir da sessão, políticas nas tabelas da loja e o teste modelo "loja A não vê dados da loja B".

## 26/11/2026 · Sessão 3 · Bloco Base

**Horas:** ≈ 1 h (ajustar com o tempo real)

**Feito**

- Dependências aprovadas: `zod` (em `packages/shared` e na API) e `argon2`.
- `packages/shared`: `signupInputSchema` (normaliza nome, e-mail em minúsculas, nome da loja; senha de 8 a 128 caracteres, sem alterar), mensagens em português; tipo `SignupResponse`.
- API: `DatabaseModule` global (fecha o pool ao desligar), `ZodValidationPipe` (400 com `fields` por campo), `createApp()` usado em produção e nos testes, `.env` carregado no `main.ts`.
- `POST /api/auth/signup`: numa transação cria usuário (argon2id), loja (`fiscal_status = incomplete`), vínculo `owner` e assinatura `trialing` com `trial_ends_at = now() + 14 dias` pelo relógio do banco. E-mail repetido → 409, sem loja órfã.
- Testes: 4 do schema compartilhado, 4 e2e do cadastro contra banco real (cadastro completo, e-mail repetido em outra caixa, dados inválidos, campos proibidos ignorados).
- Teste manual no servidor compilado: 201 no cadastro, 409 no e-mail repetido.

**Ainda não feito (de propósito)**

- O cadastro ainda não abre sessão: o usuário vai fazer login logo depois. Isso entra na sessão 4.

**Pendências de segurança (antes de publicar)**

- Limite de tentativas no cadastro e no login (rate limit).
- O 409 revela que o e-mail existe. Aceitável no cadastro por usabilidade; rever junto com o rate limit.

**Próximo passo (sessão 4)**

Login e sessão: `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`; sessão em cookie httpOnly; o cadastro já abre sessão. Proposta: tabela `sessions` no Postgres (token aleatório, guardado só o hash), sem dependência nova. Mudança no modelo de dados: precisa de aprovação.

## 26/11/2026 · Sessão 2 · Bloco Base

**Horas:** ≈ 1 h (ajustar com o tempo real)

**Feito**

- `docker-compose.yml` com Postgres 18.7 em UTC, bancos `notamotors` e `notamotors_test`; `.env.example`.
- Drizzle (`drizzle-orm`, `pg`, `drizzle-kit`) com esquema em `apps/api/src/db/schema`.
- Migração `0000_init`: `users`, `stores`, `memberships`, `subscriptions`, `store_tax_regimes`.
- Migração `0001_store_tax_regimes_no_overlap` (escrita à mão): `btree_gist` + `EXCLUDE` contra regimes sobrepostos.
- Migrações aplicadas no banco de desenvolvimento.
- Testes de integração contra banco real (7): UUID v7, períodos consecutivos aceitos, sobreposição rejeitada, mesmo período em lojas diferentes, período invertido, formato do CNPJ alfanumérico, e-mail único sem diferenciar maiúsculas.
- `pnpm check` e `pnpm build` passando.

**Decisões tomadas na sessão**

- Banco local no Docker para desenvolvimento e testes; online só na publicação.
- UUID v7, enums do Postgres, sem exclusão em cascata, `created_by` opcional, índice em `memberships.user_id`.

**Próximo passo (sessão 3)**

Cadastro: rota `POST /api/auth/signup` que, numa única transação, cria usuário (senha com argon2), loja, vínculo `owner` e assinatura em teste de 14 dias. Validação com Zod em `packages/shared`. Dependências novas a aprovar: `argon2`, `zod`.

## 26/11/2026 · Sessão 1 · Bloco Base

**Horas:** ≈ 1 h (ajustar com o tempo real)

**Feito**

- `CLAUDE.md` com os três contextos (projeto, decisões de stack e modelo, fluxo de entrada e teste grátis).
- `docs/pendencias-contador.md` (vazio).
- Monorepo pnpm em ESM: `apps/api` (NestJS 12 + SWC, rota `GET /api/health`), `apps/web` (React + Vite, página inicial), `packages/shared`, `packages/fiscal` (vazio).
- TypeScript estrito, ESLint, Prettier, Vitest com um teste em cada pacote.
- `pnpm check` e `pnpm build` passando; a API compilada responde em `/api/health`.

**Decisões tomadas na sessão**

- Trava de acesso (guard global) entra no marco 1.
- Regime tributário com data de vigência (`store_tax_regimes`) desde o marco 1.
- Tudo em ESM, TypeScript fixo em 6.0 (ver `CLAUDE.md`).

**Não verificado**

- `pnpm dev` com recarga automática (só o build e a execução foram testados).

**Próximo passo (sessão 2)**

Docker Compose com Postgres, Drizzle (dependência aprovada) e a primeira migração: `users`, `stores`, `memberships`, `subscriptions`, `store_tax_regimes`. Mostrar o esquema antes de gerar a migração.

**Pendências**

- Certificado A1 para o teste de homologação.
- Estado piloto.
