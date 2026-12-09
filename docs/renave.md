# RENAVE (Registro Nacional de Veículos em Estoque)

Pesquisa feita em 01/12/2026. Base principal: o texto oficial da **Resolução Contran nº 1.026, de 26/06/2026** (DOU de 01/07/2026, edição extra), lido na íntegra. Reconferir antes de implementar: o prazo de adequação pode ter sido prorrogado (art. 33, § 4º) e há uma versão consolidada publicada depois (29/07/2026) que não foi comparada.

## O que é e para quem vale

- Sistema eletrônico que registra **entrada e saída de veículos, novos ou usados**, das lojas (estabelecimentos do art. 330 do CTB). É o **único meio admitido** para essa escrituração e substitui o livro físico (art. 1º, § 1º).
- Mantido pela Senatran, operado tecnicamente pelo Serpro. Subsistema do Renavam (art. 1º, § 3º).
- Vale para **usados também**: o art. 5º obriga o estabelecimento a "registrar todas as operações de entrada, saída, transferência entre estabelecimentos e consignação" no RENAVE.
- **Prazo de adequação:** 90 dias da publicação (art. 33), ou seja, por volta de 29/09/2026, prorrogável pela Senatran. Reportagem da Tribuna do Norte (15/07/2026) confirma esse prazo para as lojas de usados do RN.
- **Fora do escopo do RENAVE:** a transferência de propriedade em si, o contrato de compra e venda, as assinaturas eletrônicas e o gravame do financiamento (art. 1º, § 2º). Isso segue regras próprias.

## Como a loja entra

- Pede adesão no sistema **Credencia** (Senatran), com **certificado digital e-CNPJ ICP-Brasil** e **CNAE principal de compra e venda de veículos** (arts. 7º, 8º e 10). Análise em até 30 dias.
- **Só por integradora autorizada:** a adesão "ocorrerá mediante utilização de sistema de integração operado por integradora autorizada" (art. 7º, § 1º). A loja escolhe e contrata a integradora (art. 5º, II; art. 8º, § 2º).
- Acesso sempre com e-CNPJ válido (art. 30).

## Descoberta decisiva para o NotaMotors

O Anexo da resolução (item **1.3.2.4**) proíbe de serem integradoras as **"empresas provedoras de sistemas de gestão de concessionárias, lojas de veículos, de montadoras e de importadoras de veículos"**. Além disso, integradora precisa de capital ou patrimônio de **R$ 1 milhão** (3.1.3), **ISO/IEC 27001** (4.1.1.1), RTO de até 4 h, datacenter no Brasil e programa de integridade.

Motivo dado no próprio texto (item 1.3.2): "resguardar a lisura, a imparcialidade e a confiabilidade" da escrituração, "prevenir potenciais conflitos de interesses" e "assegurar adequada segregação de funções". Uma empresa separada com os mesmos sócios também não serve: a integradora não pode ter no capital quem controle ou participe de uma das empresas vedadas (item 2.1.4). Do lado bom: integradora autorizada pela Senatran atua em todas as UFs, e o Detran não pode exigir credenciamento extra (item 1.2.2).

Consequência: **o NotaMotors não pode ser integradora do RENAVE.** O caminho é **conectar o NotaMotors a uma integradora autorizada** escolhida pela loja (ou pela gente, como parceira): o NotaMotors envia os dados de entrada e saída para a integradora, que fala com o RENAVE.

## O que cada registro exige

| Operação                       | Dados mínimos (artigo)                                                                                                                                                                                                                |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Compra de usado** (entrada)  | NF-e de compra emitida pela loja e assinatura da ATPV digital (art. 14); identificação prévia do veículo (ou vistoria), vendedor, data de entrada, valor, número e chave da NF-e, e data da assinatura do vendedor (art. 15)          |
| **Entrada de veículo próprio** | identificação prévia (ou vistoria), data, valor, "entrada em estoque de veículo próprio" (art. 16)                                                                                                                                    |
| **Venda de usado** (saída)     | comprador, data de saída, valor, **número do CRV e código de segurança**, número e chave da NF-e de venda emitida "de forma integrada e sincronizada" com o registro (art. 18); NF-e de saída + ATPV digital assinada (art. 18, § 2º) |
| **Transferência entre lojas**  | só entre lojas aderidas; concluída após confirmação da loja compradora (art. 19)                                                                                                                                                      |
| **Consignação**                | contrato eletrônico registrado no RENAVE antes de vender; consignante PF com assinatura eletrônica avançada ou qualificada (art. 20)                                                                                                  |

- Veículo com restrição ou débito não liquidado não entra (art. 11, § 2º).
- Entrar no estoque gera a anotação "veículo em estoque" no Renavam; sai com o registro de saída (art. 11).

## Por que importa para a loja

- **Multa de infração gravíssima** por falta, atraso ou fraude na escrituração (art. 25, CTB art. 330, § 5º), aplicada pelo Detran. Reincidência pode cancelar a adesão por 180 dias (art. 26).
- **Financiamento:** o gravame não pode ser registrado quando o veículo da loja não está no estoque do RENAVE (art. 34, que altera a Res. 807/2020). Sem RENAVE, a loja tem problema para vender financiado.
- **Custo:** a Senatran fixa preço mínimo e máximo das integradoras (art. 32). A associação de revendas do RN estimou R$ 29 a R$ 40 por carro na integradora, mais cadastro no Serpro (Tribuna do Norte, 15/07/2026; estimativa, não valor oficial).

## O que o NotaMotors já tem e o que falta

**Já tem:** chassi, RENAVAM e placa do veículo; vendedor e comprador com CPF/CNPJ; datas, km e valores de entrada e saída; chave da nota de entrada e da nota de venda; troca registrada como nova entrada.

**Falta (quando for integrar):**

1. **NF-e emitida pelo próprio NotaMotors**, sincronizada com o registro (art. 15, VII e art. 18, VII). Depende do certificado A1 e do contador (`docs/api-fiscal.md`).
2. **Dados novos no veículo/venda:** número do CRV e código de segurança, data/hora da assinatura do vendedor (ATPV digital), resultado da identificação prévia ou da vistoria. Mudança no modelo de dados: mostrar o esquema antes.
3. **Conexão com uma integradora autorizada:** escolher uma que ofereça API para sistemas de gestão, e colocá-la atrás de uma interface própria (como o `FiscalIssuer`), com o registro de entrada e saída idempotente.
4. **Situação "veículo em estoque vinculado"** (restrição posterior à entrada) e consulta de débitos/restrições antes de comprar.

## Situação da loja piloto (01/12/2026)

A loja de Parelhas **ainda não aderiu** ao RENAVE nem tem integradora.

- O prazo de 90 dias venceu em **28 ou 29/09/2026** (as fontes divergem sobre a data do DOU: 30/06 ou 01/07). Busca feita em 01/12/2026 **não achou prorrogação publicada** (ForeCast Fiscal, atualizada em 12/11/2026; Renavix; autocloud).
- A **Resolução Contran 1.027/2026** (18/08/2026, registro e transferência) **não adia** o RENAVE (autocloud).
- **Circular Senatran nº 2/2026** (texto oficial lido, ver a seção abaixo): troca o prazo por um cronograma de fases, que terminou em 20/11/2026. Desde então os gravames vendidos fora da regra são controlados.
- Efeitos para a loja sem adesão, segundo essas fontes: **não consegue registrar o gravame** de venda financiada em que ela é a beneficiária (art. 34), e a falta de escrituração é infração gravíssima (R$ 293,47 por autuação, aplicada pelo Detran).
- **Não confirmado:**
  - se ainda dá para aderir depois do prazo e como (provável que sim, pelo Credencia, mas nenhuma fonte diz isso expressamente);
  - se o RN já opera o RENAVE de usados. No mapa do Serpro, consultado pela Renavix em 07/08/2026, o **RN aparece "sem adesão"**: 11 UFs aderidas e operando (SP, MG, RS, PR, SC, GO, MT, MS, ES, SE, PE), 3 em homologação (BA, RO, PB) e 13 sem adesão. A informação é anterior ao cronograma da Circular 2/2026, e a Res. 1.026 tornou o RENAVE nacional (Senatran coordena, Detrans atuam integrados). Por isso não dá para concluir se a loja do RN já é obrigada a operar, ou se ainda nem consegue. O controle dos gravames (desde 20/11/2026) é feito pela Senatran com os registradores e vale para o país todo. **Confirmar com o Detran-RN ou o Serpro.**

Isso é **problema da loja agora**, independente do NotaMotors. Recomendação para a loja: falar com o contador ou o despachante, escolher uma integradora e pedir a adesão no Credencia com o e-CNPJ.

## Cronograma oficial: Circular Senatran nº 2/2026

Texto oficial lido: DOU de 30/09/2026, edição extra C, editado com base no art. 33, § 4º, da Res. 1.026, que é o dispositivo de prorrogação. A circular troca o prazo único por fases:

| Fase                   | O que acontece                                                               | Quando                     |
| ---------------------- | ---------------------------------------------------------------------------- | -------------------------- |
| Transversal (garantia) | Operação assistida: veículos da loja, consignados e com financiamento        | 12/10 a 10/11/2026         |
| Transversal, etapa E   | **Controle de conformidade dos gravames** de veículos vendidos fora da regra | **a partir de 20/11/2026** |
| Fase 1, Credencia      | Módulo novo para as **integradoras**                                         | 01 a 15/10/2026            |
| Fase 1, Credencia      | Lojas aderidas **indicam a integradora** escolhida                           | 09 a 20/10/2026            |
| Fase 2                 | Consignação e intermediação financeira no RENAVE                             | 15/10 a 10/11/2026         |
| Fase 3 (Res. 1.027)    | Intenção e comunicação de venda, assinaturas eletrônicas, transferência      | 09 a 20/11/2026            |

A circular não traz lista de integradoras. Como o módulo das integradoras só abriu em outubro, a autorização delas pelas regras novas ainda está em andamento.

## Escolha da integradora (pesquisa de 01/12/2026)

**Não foi achada lista oficial de integradoras autorizadas** (nem no gov.br nem na circular). Nenhuma das candidatas mostra número de autorização da Senatran. Por isso, a escolha precisa de **prova de autorização**: o número do processo no Credencia, a conferir com a Senatran ou o Serpro.

| Candidata                                   | Diz ser autorizada?                                                                                                              | API para sistema de gestão                                                                                                                                                                                                                               | Preço                                      | RN         |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | ---------- |
| [IntegraRenave](https://integrarenave.com/) | Não; "integração validada em homologação"                                                                                        | **A mais documentada:** REST v1, OpenAPI público, chave `X-API-Key` com chave de teste (sandbox sem cobrança), `Idempotency-Key` obrigatório, webhooks com HMAC. Mas entrada e saída ficam num `POST /requisicoes` genérico, e o resto está "no roadmap" | R$ 19,99 por requisição, sem mensalidade   | Não citado |
| [Renavix](https://www.renavix.com.br/)      | **Não ainda:** "estruturando sua candidatura" e "enquanto a autorização federal não sai"; credenciada em SP pelas regras antigas | "API para DMS e sistemas de gestão", sem documentação pública. Conecta com o sistema que a loja já usa                                                                                                                                                   | Não publicado                              | Não citado |
| [Renave Fácil](https://renavefacil.net/)    | Não diz; "participou do projeto piloto" (0 km)                                                                                   | "API Restful" para DMS, sem documentação pública                                                                                                                                                                                                         | Não publicado                              | Não citado |
| Renave.net, Renave Paraná                   | Não claro                                                                                                                        | Sem informação                                                                                                                                                                                                                                           | Renave.net: "pague quando usar", sem valor | Não citado |

Descartadas:

- **Simples Veículo**, **KAVO** e **autocloud** são sistemas de gestão (concorrentes). KAVO usa a Renavix.
- **Trillia B3**: o site atual não fala de RENAVE.

**Recomendação:** ainda não fechar com ninguém. Mandar as perguntas abaixo para **IntegraRenave, Renavix e Renave Fácil**, e escolher a primeira que (1) provar a autorização pelas regras da Res. 1.026, (2) atender lojas do RN e (3) tiver API com ambiente de teste. Pela documentação pública, a IntegraRenave é a mais pronta para integrar; a Renavix parece mais forte na operação (consignação, transferência), mas ainda espera a autorização.

### Perguntas para as integradoras

1. Vocês já são **integradora autorizada pela Senatran** pelas regras da Res. Contran 1.026/2026? Qual o número do processo ou do ato no Credencia?
2. Atendem lojas de veículos usados do **Rio Grande do Norte**? O RN já opera o RENAVE de usados?
3. A loja que ainda não aderiu: vocês fazem a adesão no Credencia? Quanto tempo leva? Há multa ou bloqueio por ter passado do prazo de 28/09/2026?
4. **API para sistema de gestão:**
   - documentação;
   - ambiente de teste (sandbox ou homologação do Serpro);
   - autenticação;
   - endpoints de entrada por compra, saída por venda e envio da NF-e de entrada e de saída;
   - consulta de aptidão do veículo;
   - webhooks;
   - chave de idempotência.
5. Quais dados vocês exigem em cada operação: CRV, código de segurança, ATPV-e, vistoria ou identificação prévia?
6. **Preço:** por operação, mensalidade, adesão. A loja precisa usar o painel ou o sistema de vocês, ou pode usar só a API?
7. Têm ISO/IEC 27001? Onde ficam os dados (no Brasil)? Como exportamos os dados se a loja trocar de integradora?

## Próximos passos sugeridos

1. Levantar as **integradoras autorizadas** pela Senatran que atendem o RN e oferecem API para software de gestão (preço por veículo, documentação, ambiente de teste). Assim, quem orienta a loja a escolher a integradora também deixa o caminho aberto para o NotaMotors se conectar a ela.
2. Confirmar no Detran-RN ou no Serpro se o RN está no módulo de usados e se a adesão depois do prazo é aceita.
3. Manter a ordem: NF-e em homologação → integração com a integradora do RENAVE.

## Fontes

- [Resolução Contran nº 1.026/2026 (texto oficial, gov.br)](https://www.gov.br/transportes/pt-br/assuntos/transito/conteudo-contran/resolucoes/resolucao10262026n.pdf)
- [gov.br: contratar a solução RENAVE](https://www.gov.br/pt-br/servicos/contratar-solucao-para-registro-eletronico-de-entrada-e-saida-de-veiculos-em-estoque-renave): **desatualizada** (última modificação 15/12/2025, anterior à Res. 1.026). Descreve o modelo antigo: público só concessionária, montadora e ITE; base legal nas portarias e na Res. 797/2020; e a empresa podia "desenvolver uma solução técnica ou contratar um integrador". Pela Res. 1.026, art. 7º, § 1º, a adesão é só por integradora autorizada. Contratação na [Loja Serpro](https://www.loja.serpro.gov.br/renave), sem preço publicado.
- [Tribuna do Norte: lojas de usados têm prazo para aderir ao RENAVE (15/07/2026)](https://tribunadonorte.com.br/economia/lojas-de-veiculos-usados-tem-prazo-para-aderir-ao-renave/)
- [Circular Senatran nº 2/2026 (texto oficial)](https://www.gov.br/transportes/pt-br/assuntos/transito/conteudo-contran/resolucoes/circular022026.pdf)
- [Serpro: perguntas sobre o Renave-WS](https://serprocrm.custhelp.com/app/answers/detail/a_id/197/~/renave)
- [ForeCast Fiscal: guia RENAVE (prazo, Circular 2/2026)](https://forecastfiscal.com.br/guias/renave)
- [Renavix: Resolução 1.026 e o prazo de 28/09/2026](https://www.renavix.com.br/resolucao-1026)
- [autocloud: Resolução 1.027 do Contran](https://www.autocloud.com.br/post/nova-resolu%C3%A7%C3%A3o-1027-do-contran)
- [Serpro: transferência digital para concessionárias e revendas (2022)](https://serpro.gov.br/menu/noticias/noticias-2022/concessionarias-revendas-carros-transferencia-digital)
