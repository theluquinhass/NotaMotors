# Publicação: onde hospedar API, telas e banco

Pesquisa feita em 09/12/2026, nas páginas públicas de cada provedor e em comparadores de preço. Nada foi contratado nem testado. **Os valores são estimativas em dólar** (a maioria dos provedores cobra em USD); conferir na calculadora de cada um, com a região de São Paulo selecionada, antes de decidir.

## O que o NotaMotors precisa

| Peça       | Exigência                                                                                                                                                      |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Banco      | **PostgreSQL 18** (as migrações usam `uuidv7()`, que só existe a partir do 18). Criar o papel `notamotors_app` e usar RLS. Backup automático e restauração.    |
| API        | Processo Node 22 sempre ligado (NestJS; depois a fila pg-boss roda dentro dele). Variáveis secretas (`DATABASE_URL`, chave de criptografia do certificado A1). |
| Telas      | Arquivos estáticos do Vite (qualquer CDN serve).                                                                                                               |
| Arquivos   | Armazenamento compatível com S3 para XML e DANFE (marco 2).                                                                                                    |
| Região     | Dados em São Paulo (decisão de 26/11/2026). A loja piloto fica no RN; São Paulo é a região de nuvem mais perto.                                                |
| Domínio    | Próprio (ex.: `app.` e `api.` no mesmo domínio), para o cookie `nm_session` (`SameSite=Lax`, `Secure`) funcionar entre telas e API.                            |
| Quem cuida | Um desenvolvedor, ~2 h por dia: quanto menos servidor para manter (atualização, backup, segurança), melhor.                                                    |

## Descartados

| Opção                           | Motivo                                                                                                                           |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Magalu Cloud (banco gerenciado) | Só tem PostgreSQL 15, 16 e 17; sem o 18, o `uuidv7()` das migrações não existe. Reavaliar quando houver 18.                      |
| Render, Railway                 | Sem região em São Paulo.                                                                                                         |
| Supabase                        | Tem São Paulo, mas é uma plataforma inteira (auth, storage, APIs) da qual usaríamos só o Postgres; PostgreSQL 18 não confirmado. |
| Azure (Brasil Sul)              | PostgreSQL 18 aparecia como prévia no Flexible Server; custo e configuração parecidos com AWS, sem vantagem para o piloto.       |

## Opções

Custo mensal estimado para **uma loja piloto** (tráfego baixo, banco de poucos GB), sem impostos e sem o domínio.

| #   | Opção                                                                          | Postgres 18 em SP                    | Custo/mês (estimado)                                                                                    | Configuração    | O que fica com você                                   |
| --- | ------------------------------------------------------------------------------ | ------------------------------------ | ------------------------------------------------------------------------------------------------------- | --------------- | ----------------------------------------------------- |
| A   | **Fly.io** (API em `gru`) + **Neon** (Postgres em `sa-east-1`)                 | Sim (Neon: 18 padrão desde jun/2026) | API ~US$ 4–6 + banco ~US$ 20 (0,25 CU sempre ligado a US$ 0,106/CU-hora) ≈ **US$ 25–30**                | Baixa           | Dois fornecedores; conferir criação de papéis no Neon |
| B   | **Fly.io** tudo: API + Managed Postgres, ambos em `gru`                        | Sim (desde 01/12/2026)               | API ~US$ 4–6 + Managed Postgres Basic US$ 38 ≈ **US$ 45**                                               | Baixa           | Um fornecedor só                                      |
| C   | **Google Cloud**: Cloud Run + Cloud SQL, em `southamerica-east1`               | Sim (GA em 16/12/2025)               | Cloud Run com 1 instância mínima ~US$ 18 + Cloud SQL menor (preço de SP não confirmado) ≈ **US$ 40–70** | Média           | IAM, rede e conexão do Cloud SQL                      |
| D   | **AWS**: contêiner (ECS) + RDS, em `sa-east-1`                                 | Sim (GA em 14/11/2025)               | RDS `db.t4g.micro` ~US$ 25 + contêiner e balanceador ~US$ 30+ ≈ **US$ 60–90**                           | Alta            | VPC, balanceador, permissões                          |
| E   | **Um servidor (VPS) no Brasil** com Docker: API + Postgres 18 na mesma máquina | Você instala                         | VM pequena a partir de ~R$ 20–60 (ex.: Locaweb Micro R$ 20) + armazenamento de backup                   | Alta e contínua | Atualizações, backup, segurança, disco cheio          |

Telas (estáticos) em qualquer opção: **Cloudflare Pages** (plano gratuito) ou a própria CDN do provedor. Domínio `.com.br` no Registro.br.

Arquivos (S3) no marco 2: Tigris (opções A e B, dentro do Fly), Cloud Storage (C), S3 `sa-east-1` (D) ou Object Storage da Magalu (E, compatível com S3).

### Detalhes que pesam

- **A (Fly + Neon):** o mais barato com banco gerenciado. No plano Launch do Neon dá para **desligar o "scale to zero"**, que senão faz o banco dormir após 5 minutos e a primeira requisição demorar. Backup com volta no tempo incluído. API e banco ficam ambos em São Paulo (Fly `gru` e AWS `sa-east-1`). Conferir: criar o papel `notamotors_app` com `CREATE ROLE` (o Neon permite criar papéis, mas confirmar se o papel criado fica sem `BYPASSRLS`, como exige o `CLAUDE.md`).
- **B (só Fly):** mais simples de administrar, um painel e uma fatura. O plano de US$ 4 do Managed Postgres é para desenvolvimento; para a loja piloto, o Basic. Desde fev/2026 o Fly cobra tráfego entre regiões: API e banco precisam ficar ambos em `gru`.
- **C e D:** fazem sentido quando houver muitas lojas ou exigência de contrato com nuvem grande; para o piloto, custam mais e tomam horas de configuração que faltam no orçamento de ~2 h/dia.
- **E (VPS):** o mais barato, mas backup, atualização de segurança e monitoramento viram trabalho seu, todo mês. Um erro de backup aqui perde notas fiscais e estoque da loja.

## Recomendação

**Opção A (Fly.io em São Paulo + Neon em São Paulo)** para a loja piloto: banco gerenciado com Postgres 18, backup incluído, custo perto de US$ 25–30 por mês e pouca configuração. O código lê só `DATABASE_URL`, então trocar de banco depois (para B, C ou D) é exportar, importar e mudar a variável.

Se preferir um fornecedor só, **B** custa uns US$ 15 a mais por mês e simplifica a fatura.

## Antes de contratar (conferir)

1. Preço real em São Paulo na calculadora de cada um (Fly `gru`, Neon `sa-east-1`).
2. Neon: papel da API sem `BYPASSRLS`; `uuidv7()` disponível; scale to zero desligado.
3. Fly: forma de pagamento aceita (cartão internacional) e cobrança em dólar com IOF.
4. Domínio: registrar no Registro.br e apontar `app.` (telas) e `api.` (API).
5. Segredos: `DATABASE_URL`, `DATABASE_ADMIN_URL` (só para migrações) e a chave de criptografia do certificado A1 como segredos do provedor, nunca no repositório.

## Decisões pendentes (suas)

- ~~Qual opção~~ **Decidido em 09/12/2026: opção A (Fly.io em `gru` + Neon em `sa-east-1`).**
- Teto de custo mensal.
- Nome do domínio.

## Fontes

- Neon: [PostgreSQL 18 GA e padrão (changelog mai–jun/2026)](https://neon.com/docs/changelog/2026-05-01), [São Paulo GA (fev/2025)](https://neon.tech/docs/changelog/2025-02-28), [preços](https://neon.com/pricing), [scale to zero no Launch](https://neon.com/faqs/managed-postgres-platforms-free-development-staging-environments).
- Fly.io: [Managed Postgres (regiões, inclui `gru`)](https://fly.io/docs/mpg), [Postgres 18 no MPG (01/12/2026)](https://fly.io/changelog/create-a-postgres-18-cluster-with-flyctl/), [preço do MPG](https://fly.io/mpg), [plano de US$ 4](https://fly.io/changelog/highly-available-managed-postgres-for-4-a-month/), [tráfego entre regiões](https://community.fly.io/t/we-are-going-to-start-charging-for-mpg-inter-region-private-network-usage-from-febuary-2026/26561), [preço das máquinas](https://fly.io/docs/about/pricing/).
- Google Cloud: [Cloud SQL PostgreSQL 18 GA](https://cloud.google.com/sql/docs/postgres/release-notes?hl=pt-br), [preço do Cloud SQL](https://cloud.google.com/sql/pricing?authuser=0&hl=pt-br), [preço do Cloud Run](https://cloud.google.com/run/pricing/?hl=pt-br).
- AWS: [RDS PostgreSQL 18 GA](https://aws.amazon.com/pt/about-aws/whats-new/2025/11/amazon-rds-postgresql-major-version-18/), [preço do RDS PostgreSQL](https://aws.amazon.com/pt/rds/postgresql/pricing/), [estimativa `db.t4g.micro` (Bytebase)](https://www.bytebase.com/dbcost/rds/instance/db.t4g.micro/).
- Magalu Cloud: [versões do PostgreSQL no DBaaS](http://docs.magalu.cloud/docs/dbaas/postgres/security-monitoring/versions), [preços do DBaaS](https://docs.magalu.cloud/docs/dbaas/prices).
- Supabase: [preços](https://supabase.com/pricing).
- Azure: [PostgreSQL 18 em prévia no Flexible Server](https://techcommunity.microsoft.com/blog/adforpostgresql/postgresql-18-preview-on-azure-postgres-flexible-server/4456388).
- Locaweb: [preços de máquinas virtuais](https://www.locaweb.com.br/locaweb-cloud/precos/).
