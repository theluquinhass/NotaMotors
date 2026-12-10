# API fiscal: Focus NFe × NFE.io

Pesquisa feita em 01/12/2026, nas documentações públicas das duas empresas. Nada foi testado ainda (sem certificado A1). Reconferir antes de contratar.

## Contexto

- Estado piloto: **Rio Grande do Norte (Parelhas)**. A NF-e de contribuintes do RN é autorizada pela **SVRS** (Sefaz Virtual do Rio Grande do Sul), conforme a Portaria GS/SET nº 16/2013 e aviso da SEFAZ-RN de 2024. Em contingência, o ambiente nacional SVC-AN. As duas APIs cuidam disso; não precisamos falar com a SVRS direto.
- **As duas exigem certificado A1 até para homologação** (a homologação é o ambiente real da SEFAZ, marcado como teste, com "SEM VALOR FISCAL" no DANFE). Sem certificado, não há emissão de teste em nenhuma delas.
- **Grupo de veículo da NF-e (`veicProd`) é para veículo novo (0 km).** Para seminovo, o que entra é o indicador de bem móvel usado (`indBemMovelUsado`), ligado ao crédito presumido da reforma tributária. Como descrever o seminovo no item (chassi, RENAVAM, placa em informações adicionais?) é pergunta para o contador (item 2 de `pendencias-contador.md`).

## Comparação

| Ponto                        | Focus NFe                                                                                                                                                                                           | NFE.io                                                                                                                                       |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Ambientes                    | URLs separadas: `homologacao.focusnfe.com.br` e `api.focusnfe.com.br` (`/v2`)                                                                                                                       | Mesmo host (`api.nfse.io/v2`); o ambiente vem da inscrição estadual cadastrada                                                               |
| Autenticação                 | HTTP Basic com o token (senha vazia)                                                                                                                                                                | Cabeçalho `Authorization` com a chave da API                                                                                                 |
| Emissão                      | `POST /v2/nfe?ref=<nossa referência>`; assíncrona (`processando_autorizacao` → `autorizado` / `erro_autorizacao`); consulta `GET /v2/nfe/{ref}`                                                     | `POST /v2/companies/{id}/productinvoices`; assíncrona (`Created`, `Processing`, `Issued`, `Error`, `IssueDenied`…); consulta pelo `id` deles |
| Emissão duplicada            | Referência é nossa (`ref` = id da venda). Reenvio do mesmo `ref` devolve `already_processed` ou `pending_operation`, mas a documentação **não promete** idempotência                                | **Sem chave de idempotência**: "cada POST de emissão cria uma nova nota". Em falha de rede, orientam consultar a lista antes de reenviar     |
| Webhook                      | `POST /v2/hooks` (evento `nfe`), com cabeçalho de autorização configurável e reenvio de notificação perdida                                                                                         | Eventos `product_invoice.issued_successfully`, `issued_error` etc.; entrega "pelo menos uma vez" (`X-Hook-Id`)                               |
| Certificado A1               | `POST /v2/empresas` com `arquivo_certificado_base64` e `senha_certificado`; valida CNPJ e validade; tem `dry_run=1`                                                                                 | Upload em `/companies/{id}/certificates` (campos não lidos)                                                                                  |
| Bem móvel usado              | `bem_movel_usado` (tag `indBemMovelUsado`) no item                                                                                                                                                  | `usedMovableGood` no item, desde 19/08/2026                                                                                                  |
| Veículo 0 km (`veicProd`)    | Campos `veiculo_*` no item (chassi, cor, combustível, anos, marca/modelo…)                                                                                                                          | `items[].vehicleDetail`                                                                                                                      |
| Reforma tributária (IBS/CBS) | Campos `ibs_cbs_situacao_tributaria`, `ibs_cbs_classificacao_tributaria`, alíquotas e valores, crédito presumido (NT 2025.002-RTC v1.52)                                                            | Grupo `items[].tax.IBSCBS` (`situationCode`, `classCode`); modo `OfficialService` usa a calculadora oficial; não aceita Imposto Seletivo     |
| Preço                        | Público: **Solo R$ 94,90/mês**, 1 CNPJ, 100 documentos, R$ 0,11 por documento extra; **Start R$ 119,90**, 3 CNPJs (R$ 39,90 por CNPJ a mais); 30 dias de teste. Homologação gratuita: não informado | NF-e **sem preço público** ("fale com um especialista"); a página de preços é de NFS-e                                                       |

## Recomendação

**Focus NFe** para o teste de homologação e o marco 2:

1. A referência da nota é nossa (`ref` = id da venda), o que encaixa na regra do `CLAUDE.md`: "a mesma venda nunca gera duas notas". Mesmo assim, a garantia fica do nosso lado: tabela de emissões com uma emissão ativa por venda, consulta por `ref` antes de qualquer reenvio e webhook tratado como "pode chegar duas vezes".
2. Preço público e previsível para a loja piloto (Solo: R$ 94,90 com 100 documentos).
3. Homologação e produção em URLs separadas: difícil emitir em produção por engano (regra do `CLAUDE.md`: só homologação durante o desenvolvimento).
4. Já tem os campos de bem móvel usado e IBS/CBS.

Pontos a confirmar com o suporte da Focus antes de contratar: (a) o que acontece ao reenviar o mesmo `ref` (idempotência documentada?); (b) se a homologação conta documentos do plano; (c) se o teste de 30 dias cobre a homologação com o certificado da loja piloto.

## Implementação (09/12/2026)

`FocusNfeIssuer` em `packages/fiscal/src/focus-nfe-issuer.ts`, testado com a Focus simulada (sem rede):

- Só homologação: o endereço de produção não existe no código e `environment: 'production'` é recusado.
- HTTP Basic com o token (`FOCUS_NFE_TOKEN_HOMOLOGACAO`) como usuário. Sem a variável, a API usa o emissor falso.
- Uma venda, uma nota: consulta `GET /v2/nfe/{ref}` antes de todo `POST /v2/nfe?ref=`; `pending_operation` e `already_processed` levam a uma nova consulta, nunca a outro envio.
- Status: `processando_autorizacao` → em processamento; `autorizado` → autorizada; `erro_autorizacao` e `denegado` → rejeitada; 400/415/422 de validação → falha (nenhuma nota criada); 401, 5xx e status desconhecido lançam erro e o pedido fica aberto.
- Webhook lido no formato da consulta (`ref` obrigatório); `cancelado` é ignorado até o cancelamento (marco 2).
- Códigos fiscais da nota só pelas regras (`FiscalCodes`); IBS/CBS sem alíquotas nem valores até haver regra validada.

Documentação lida em 09/12/2026. Conferir na primeira nota em homologação:

1. Lista de itens: o pedido da documentação usa `items`, a consulta e a página de campos usam `itens`.
2. Valores decimais enviados como texto (`"52900.50"`), para não usar float.
3. Se o token é da conta ou de cada empresa (não documentado) e como a empresa é cadastrada (`/v2/empresas` não aparece nas páginas lidas).
4. Se o grupo `gIBSCBS` (base, alíquotas e valores) é obrigatório para o CST que o contador indicar.
5. Se a Focus manda o `authorization` no cabeçalho `Authorization` quando `authorization_header` é omitido (o que a rota espera).

### Carta de correção (10/12/2026)

`POST /v2/nfe/{ref}/carta_correcao` com `correcao` (15 a 1000 caracteres), síncrona na SEFAZ. `autorizado` devolve `numero_carta_correcao`; `erro_autorizacao` e 400/404/422 (ex.: `nfe_nao_autorizada`) → recusada. 5xx ou rede: 503, sem gravar (a consulta da nota não mostra as cartas, então não há como conferir; reenviar não faz mal, vale a última).

A Focus diz: "É possível enviar até 20 correções diferentes, sendo que será válido sempre a última correção enviada." Não podem ser corrigidos (Focus, sem citar a norma): "as variáveis que determinam o valor do imposto (base de cálculo, alíquota, etc.)", "a correção de dados cadastrais que implique mudança do remetente ou do destinatário" e "a data de emissão ou de saída". O texto não é conferido pelo sistema; o formulário mostra esses limites. Prazo: não documentado.

### Cancelamento (10/12/2026)

`DELETE /v2/nfe/{ref}` com `justificativa` (15 a 255 caracteres), síncrono na SEFAZ. `cancelado` → cancelada; `erro_cancelamento` e 400/404/422 (ex.: `nfe_nao_autorizada`) → recusado, e a nota continua autorizada. 5xx ou rede: a API consulta a nota antes de concluir.

Prazo: a Focus diz "A NFe poderá ser cancelada em até 24 horas após a emissão. No entanto, alguns estados podem permitir um prazo maior para o cancelamento", sem citar a norma. Por isso o prazo não está no código: a recusa da SEFAZ aparece na tela. Fonte da regra para o RN: perguntar ao contador.

Não está documentado que o webhook `nfe` dispara no cancelamento; se vier um aviso com `cancelado`, ele é registrado (consulta confirma).

### Webhook (09/12/2026)

Rota `POST /api/webhooks/focus-nfe` (pública; `FocusNfeWebhookController`):

- Autenticação: cabeçalho `Authorization` igual a `FOCUS_NFE_WEBHOOK_SECRET`, em comparação de tempo constante. Sem o segredo configurado: 503; segredo errado: 401.
- O corpo não é tomado como verdade: só a referência é aproveitada, e só se existir no banco. A situação gravada vem da consulta à Focus (`GET /v2/nfe/{ref}`). Aviso forjado, atrasado ou repetido não muda nada.
- 200 para todo aviso autenticado, inclusive referência desconhecida, para a Focus não reenviar sem fim. 202 se a consulta à Focus falhar: o pedido continua em aberto.

Cadastro na Focus, uma vez, quando houver o token e a URL pública da API:

```
curl -u "$FOCUS_NFE_TOKEN_HOMOLOGACAO:" -X POST https://homologacao.focusnfe.com.br/v2/hooks \
  -H 'content-type: application/json' \
  -d '{"cnpj": "<CNPJ da loja>", "event": "nfe", "url": "https://<api>/api/webhooks/focus-nfe", "authorization": "<FOCUS_NFE_WEBHOOK_SECRET>"}'
```

## Próximos passos

1. **Sem certificado (já dá para fazer):** interface `EmissorFiscal` no código, com um emissor falso para os testes, e o desenho da tabela de emissões (uma por venda). Nenhuma alíquota, CFOP, CST ou cClassTrib inventado: esses valores esperam o contador.
2. **Com certificado:** cadastrar a empresa piloto na Focus (homologação), emitir uma nota de teste de um seminovo e guardar o XML de exemplo sem dados pessoais.
3. **Com o contador:** item 2 de `pendencias-contador.md` (como descrever o seminovo na NF-e, natureza da operação, CFOP e tributação de usados no RN).

## Fontes

- Focus NFe: [documentação da API](https://doc.focusnfe.com.br/), [emitir NF-e](https://doc.focusnfe.com.br/reference/emitir_nfe.md), [webhooks](https://doc.focusnfe.com.br/docs/webhooks.md), [empresas](https://doc.focusnfe.com.br/reference/criar_empresa.md), [IBS e CBS](https://doc.focusnfe.com.br/docs/ibs-e-cbs.md), [campos da NF-e](https://campos.focusnfe.com.br/nfe/NotaFiscalXML.html), [preços](https://focusnfe.com.br/precos/)
- NFE.io: [quickstart NF-e](https://nfe.io/docs/documentacao/reforma-tributaria/conceitos-funcionais/nota-fiscal-de-produto/quickstart-nfe-api/), [processamento e idempotência](https://nfe.io/docs/emissao-nfe-nfce-processamento-resiliencia-e-contingencia/), [layout NF-e RTC](https://nfe.io/docs/documentacao/reforma-tributaria/conceitos-funcionais/nota-fiscal-de-produto/documentacao-layout-nfe-rtc/), [certificados](https://nfe.io/docs/desenvolvedores/rest-api/nota-fiscal-de-produto-v2/companies-certificates/), [NF-e de produto](https://nfe.io/nota-fiscal-de-produto-eletronica/)
- RN/SVRS: [Portaria GS/SET nº 16/2013](https://www.normasbrasil.com.br/norma/portaria-16-2013-rn_250912.html), [aviso SEFAZ-RN 2024](https://www.legisweb.com.br/noticia/?id=28841)
