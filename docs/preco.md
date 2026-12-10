# Preço do NotaMotors

Pesquisa feita em 09/12/2026, nas páginas públicas dos concorrentes e em comparadores. Preços dos concorrentes como estavam no site nesse dia; conferir antes de usar em material de venda. **Nenhum preço foi decidido**: este documento é para a conversa com a loja piloto.

## Quanto custa atender uma loja

Suposições: dólar a R$ 5,50; hospedagem da opção A de `docs/publicacao.md` (~US$ 30/mês ≈ R$ 165, dividida entre as lojas); API de nota Focus NFe (`docs/api-fiscal.md`): Solo R$ 94,90 (1 CNPJ, 100 documentos), Start R$ 119,90 (3 CNPJs), R$ 39,90 por CNPJ a mais, R$ 0,11 por documento extra.

| Lojas pagantes | Hospedagem por loja | Focus por loja    | **Custo por loja** |
| -------------- | ------------------- | ----------------- | ------------------ |
| 1              | R$ 165              | R$ 94,90 (Solo)   | **~R$ 260**        |
| 3              | R$ 55               | R$ 40 (Start ÷ 3) | **~R$ 95**         |
| 10             | ~R$ 17              | ~R$ 40            | **~R$ 57**         |
| 30             | ~R$ 6–10            | ~R$ 40            | **~R$ 46–50**      |

Ainda fora da conta (decidir ou perguntar):

- Taxa do gateway de pagamento (gateway não escolhido).
- Imposto sobre o faturamento do NotaMotors: perguntar ao contador.
- RENAVE: a integradora é contratada pela loja nos concorrentes (ex.: Revendou com a RenaveAuto; Kalman cita tarifa federal de R$ 5,48 por registro). Definir se o NotaMotors repassa ou só integra.
- Consultas pagas (placa, FIPE, Detran), se entrarem no produto.

**O custo que cresce por loja é a nota fiscal (~R$ 40 por CNPJ na Focus).** A hospedagem quase some a partir de 10 lojas.

## Concorrentes

| Sistema         | Preço de entrada/mês                              | Nota fiscal no plano de entrada                   | RENAVE                                              | Outros limites do plano de entrada                          |
| --------------- | ------------------------------------------------- | ------------------------------------------------- | --------------------------------------------------- | ----------------------------------------------------------- |
| Kalman          | **R$ 69,90** (preço de lançamento)                | 100 notas/mês por CNPJ; R$ 0,12 por nota extra    | Opcional; tarifa federal R$ 5,48 por registro       | Perfil "até 20 vendas/mês"; plano Automático R$ 99,90       |
| Revendi         | R$ 104,30                                         | Não menciona                                      | Não menciona                                        | 20 veículos, 2 usuários; planos de R$ 209,30 e R$ 349,30    |
| **Revendou**    | **R$ 139,90**                                     | **Sem limite**, incluída (certificado A1 à parte) | Sim, envio automático via RenaveAuto (paga à parte) | 5 usuários; carros e motos; planos de R$ 249,90 e R$ 449,90 |
| Autocerto       | R$ 150                                            | Não confirmado                                    | Sim                                                 | 100 veículos, site grátis (página possivelmente antiga)     |
| Simples Veículo | R$ 169,90 (só nota); gestão a partir de R$ 399,90 | Plano só de nota                                  | Não confirmado                                      | Inicial com 25 veículos                                     |
| RPM Systems     | R$ 189,90                                         | Não confirmado                                    | Não confirmado                                      | Até 25 veículos; planos de R$ 299,90 e R$ 499,90            |
| Gestor Revenda  | R$ 199,90                                         | Não confirmado                                    | Não confirmado                                      | Até 50 veículos (fonte: comparativo de terceiro)            |
| PlataformaWeb   | R$ 249,64                                         | 6 notas                                           | Não confirmado                                      | 10 veículos                                                 |
| System4R        | R$ 449 (plano completo)                           | Não confirmado                                    | Não confirmado                                      | Também tem opção gratuita                                   |
| Autoconf        | R$ 499 (Pro)                                      | Não confirmado                                    | Não confirmado                                      | Premium R$ 899                                              |

O que se vê:

- **Faixa de quem já inclui nota no plano de entrada: R$ 70 a R$ 170.** Acima disso, o preço vem com site, CRM, anúncios e mais usuários.
- **Nenhuma das páginas lidas fala em reforma tributária (IBS/CBS) nem em crédito presumido do usado.** É o diferencial do NotaMotors junto com a formalização guiada.
- O Revendou já atende carros e motos com nota sem limite e RENAVE a R$ 139,90: é o concorrente mais parecido.

## Conclusão

- **R$ 99,90 (proposta antiga do `CLAUDE.md`)** fica no meio da faixa, mas a margem é pequena: ~R$ 43 por loja com 10 lojas, antes de gateway e imposto; com menos de 3 lojas, prejuízo.
- **Acima de ~R$ 170 com só estoque, vendas e nota**, o NotaMotors fica mais caro que o Revendou sem ter site, CRM nem anúncios.

## Sugestão (para validar com a loja piloto)

- **Um plano só, com nota: R$ 139,90/mês**, com **100 notas** incluídas (≈ 50 carros comprados e vendidos de pessoa física) e nota extra cobrada à parte. Margem ~R$ 83 por loja com 10 lojas, antes de gateway e imposto.
- **Preço de fundador: R$ 119,90/mês por 12 meses** para as primeiras 10 lojas, em troca de conversa de uso e indicação.
- Teste grátis de 14 dias continua como está (sem nota, conforme o `CLAUDE.md`).
- Venda pelo diferencial: **nota já nas regras da reforma tributária (IBS/CBS) e formalização guiada**, não por preço.
- Rever a escolha da API fiscal se a margem apertar: o custo de ~R$ 40 por CNPJ na Focus pesa mais que toda a hospedagem.

## Perguntas para a loja piloto

1. Quanto paga hoje por sistema, emissor de nota e contador para as notas dos carros?
2. Quantos carros e motos compra e vende por mês? Quantos de pessoa física?
3. Pagaria R$ 139,90 por estoque, vendas e nota? E R$ 119,90 como fundador?
4. O que mais pesa: nota sem dor de cabeça, controle de lucro por carro ou RENAVE?
5. Já usou ou avaliou Revendou, Kalman ou outro? Por que parou ou não contratou?

## Fontes

- [Revendou: planos e recursos](https://revendou.app/)
- [Kalman: planos](https://kalmansystems.com.br/)
- [Revendi: planos](https://revendi.online/)
- [Autocerto](https://autocerto.com/)
- [Simples Veículo](https://simplesveiculo.com.br/) e [quanto custa um sistema para loja de carros](https://simplesveiculo.com.br/quanto-custa-sistema-para-loja-de-carros/)
- [RPM Systems: comparativo 2026](https://rpmsystems.com.br/comparativo-sistemas-para-revenda-de-veiculos)
- [System4R](https://www.system4r.com/)
- [PlataformaWeb](https://plataformaweb.com.br/)
- [Autoconf](https://autoconf.com.br/)
- Custos: `docs/publicacao.md` (hospedagem) e `docs/api-fiscal.md` (Focus NFe).
