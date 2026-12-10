import {
  CANCEL_REASON_MAX,
  CANCEL_REASON_MIN,
  CORRECTION_TEXT_MAX,
  CORRECTION_TEXT_MIN,
  type CancellationResult,
  type CorrectionResult,
  type FiscalEnvironment,
  type FiscalIssuer,
  type IssuanceResult,
  type SaleInvoiceDraft,
} from './issuer.js';

/**
 * Só homologação: o endereço de produção nem existe neste código (CLAUDE.md: durante o
 * desenvolvimento, emitir somente em homologação). Documentação: https://doc.focusnfe.com.br/
 */
export const FOCUS_NFE_HOMOLOGATION_URL = 'https://homologacao.focusnfe.com.br/v2';

/** Corpo da consulta (`GET /v2/nfe/{ref}`), o mesmo que chega pelo webhook. */
interface FocusNfeStatusBody {
  ref?: string;
  status?: string;
  status_sefaz?: string | number | null;
  mensagem_sefaz?: string | null;
  chave_nfe?: string | null;
  numero?: string | number | null;
  serie?: string | number | null;
}

/** Corpo de erro da API (`ErrorResponse`). */
interface FocusNfeErrorBody {
  codigo?: string;
  mensagem?: string;
  erros?: { mensagem?: string; campo?: string }[];
}

/** O token foi recusado (401): problema de configuração, não da nota. */
export class FocusNfeAuthError extends Error {
  constructor() {
    super('Token da Focus NFe recusado (confira FOCUS_NFE_TOKEN_HOMOLOGACAO)');
  }
}

/** Resposta que não sabemos tratar (5xx, status desconhecido): o pedido fica em aberto. */
export class FocusNfeUnexpectedError extends Error {}

const str = (v: string | number | null | undefined) =>
  v === null || v === undefined || v === '' ? null : String(v);

/** Centavos → "52900.00" (sem float). */
function decimal(cents: number): string {
  if (!Number.isSafeInteger(cents) || cents < 0) throw new Error(`Centavos inválidos: ${cents}`);
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
}

/** Data e hora no horário de Brasília com o fuso explícito, como pede `data_emissao`. */
export function brasiliaDateTime(date: Date): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  // Sem horário de verão desde 2019: Brasília é sempre UTC−3.
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}-03:00`;
}

/**
 * JSON da NF-e no formato da Focus. Tudo que é decisão fiscal vem de `invoice.codes`
 * (regras validadas por contador); aqui só ficam valores que o próprio leiaute define para
 * uma nota de venda (saída, um item, quantidade 1).
 *
 * A conferir na primeira emissão em homologação (docs/api-fiscal.md): a documentação usa
 * `items` no pedido e `itens` na consulta; valores decimais enviados como texto.
 */
export function focusNfePayload(invoice: SaleInvoiceDraft, issuedAt: Date) {
  const { codes, recipient, vehicle } = invoice;
  const amount = decimal(invoice.amount);
  const address = recipient.address;
  return {
    natureza_operacao: codes.operationNature,
    data_emissao: brasiliaDateTime(issuedAt),
    tipo_documento: 1, // tpNF 1 = saída (venda)
    finalidade_emissao: codes.purpose,
    local_destino: invoice.issuer.uf === address.uf ? 1 : 2, // idDest: 1 interna, 2 interestadual
    consumidor_final: codes.finalConsumer,
    presenca_comprador: codes.buyerPresence,
    modalidade_frete: codes.freightMode,
    cnpj_emitente: invoice.issuer.cnpj,
    inscricao_estadual_emitente: invoice.issuer.stateRegistration,
    nome_destinatario: recipient.name,
    ...(recipient.kind === 'company'
      ? { cnpj_destinatario: recipient.document }
      : { cpf_destinatario: recipient.document }),
    ...(recipient.stateRegistration
      ? { inscricao_estadual_destinatario: recipient.stateRegistration }
      : {}),
    indicador_inscricao_estadual_destinatario: codes.recipientStateRegistrationIndicator,
    logradouro_destinatario: address.street,
    numero_destinatario: address.number,
    bairro_destinatario: address.district,
    municipio_destinatario: address.city,
    ...(address.cityIbgeCode ? { codigo_municipio_destinatario: address.cityIbgeCode } : {}),
    uf_destinatario: address.uf,
    ...(address.postalCode ? { cep_destinatario: address.postalCode } : {}),
    items: [
      {
        numero_item: 1,
        codigo_produto: vehicle.chassis,
        descricao: vehicle.description,
        cfop: codes.cfop,
        codigo_ncm: codes.ncm,
        unidade_comercial: 'UN',
        quantidade_comercial: 1,
        valor_unitario_comercial: amount,
        valor_bruto: amount,
        icms_origem: codes.icmsOrigin,
        icms_situacao_tributaria: codes.icmsSituation,
        pis_situacao_tributaria: codes.pisSituation,
        cofins_situacao_tributaria: codes.cofinsSituation,
        ibs_cbs_situacao_tributaria: codes.ibsCbsSituation,
        ibs_cbs_classificacao_tributaria: codes.ibsCbsClassification,
        // indBemMovelUsado = 1: bem móvel usado (seminovo).
        ...(vehicle.usedGood ? { bem_movel_usado: 1 } : {}),
      },
    ],
  };
}

/** Lê a situação da nota (consulta ou webhook). Status desconhecido: null. */
function toResult(body: FocusNfeStatusBody, reference: string): IssuanceResult | null {
  const base = {
    reference,
    accessKey: null,
    number: null,
    series: null,
    sefazCode: str(body.status_sefaz),
    sefazMessage: str(body.mensagem_sefaz),
  };
  switch (body.status) {
    case 'processando_autorizacao':
      return { ...base, status: 'processing' };
    case 'autorizado':
    case 'cancelado':
      // Cancelada continua com chave, número e série (a nota existiu).
      return {
        ...base,
        status: body.status === 'autorizado' ? 'authorized' : 'cancelled',
        accessKey: str(body.chave_nfe)?.replace(/^NFe/, '') ?? null,
        number: str(body.numero),
        series: str(body.serie),
      };
    case 'erro_autorizacao':
    case 'denegado':
      return { ...base, status: 'rejected' };
    default:
      return null;
  }
}

function errorMessage(body: FocusNfeErrorBody): string {
  const details = (body.erros ?? [])
    .map((e) => [e.campo, e.mensagem].filter(Boolean).join(': '))
    .filter(Boolean);
  return [body.mensagem ?? 'Erro na Focus NFe', ...details].join(' | ');
}

export interface FocusNfeIssuerOptions {
  /** Token da API de homologação. Nunca registrado em log. */
  token: string;
  /** Injetável nos testes; por padrão, o `fetch` do Node. */
  fetch?: typeof fetch;
  /** Relógio da data de emissão; injetável nos testes. */
  now?: () => Date;
}

/**
 * Emissor da Focus NFe em homologação. A garantia de "uma venda, uma nota" é nossa:
 * a documentação não promete idempotência do `ref`, então toda emissão consulta antes de
 * enviar e, se a Focus disser que o `ref` já está em andamento ou autorizado, consulta de novo
 * em vez de reenviar.
 */
export class FocusNfeIssuer implements FiscalIssuer {
  readonly provider = 'focus_nfe' as const;
  private readonly fetch: typeof fetch;
  private readonly now: () => Date;
  private readonly authorization: string;

  constructor(options: FocusNfeIssuerOptions) {
    if (!options.token) throw new Error('Token da Focus NFe não informado');
    this.fetch = options.fetch ?? fetch;
    this.now = options.now ?? (() => new Date());
    // HTTP Basic: usuário = token, senha em branco.
    this.authorization = `Basic ${btoa(`${options.token}:`)}`;
  }

  async issue(input: {
    reference: string;
    environment: FiscalEnvironment;
    invoice: SaleInvoiceDraft;
  }): Promise<IssuanceResult> {
    assertHomologation(input.environment);

    const existing = await this.getStatus(input.reference, input.environment);
    if (existing) return existing;

    const res = await this.request(
      'POST',
      `/nfe?ref=${encodeURIComponent(input.reference)}`,
      focusNfePayload(input.invoice, this.now()),
    );
    if (res.status === 201 || res.status === 202) {
      const result = toResult((await res.json()) as FocusNfeStatusBody, input.reference);
      if (!result) throw new FocusNfeUnexpectedError('Status desconhecido na emissão');
      return result;
    }

    const body = await readError(res);
    if (
      res.status === 422 &&
      (body.codigo === 'pending_operation' || body.codigo === 'already_processed')
    ) {
      // A nota já existe lá: vale a situação dela, nunca um segundo envio.
      const current = await this.getStatus(input.reference, input.environment);
      if (current) return current;
      throw new FocusNfeUnexpectedError(`Focus NFe: ${body.codigo} sem nota na consulta`);
    }
    if (res.status === 400 || res.status === 415 || res.status === 422) {
      // Recusada antes de ir à SEFAZ (validação): nenhuma nota foi criada.
      return {
        reference: input.reference,
        status: 'failed',
        accessKey: null,
        number: null,
        series: null,
        sefazCode: body.codigo ?? String(res.status),
        sefazMessage: errorMessage(body),
      };
    }
    throw new FocusNfeUnexpectedError(`Focus NFe respondeu ${res.status} na emissão`);
  }

  async getStatus(
    reference: string,
    environment: FiscalEnvironment = 'homologation',
  ): Promise<IssuanceResult | null> {
    assertHomologation(environment);
    const res = await this.request('GET', `/nfe/${encodeURIComponent(reference)}`);
    if (res.status === 404) return null;
    if (res.status !== 200) {
      throw new FocusNfeUnexpectedError(`Focus NFe respondeu ${res.status} na consulta`);
    }
    const result = toResult((await res.json()) as FocusNfeStatusBody, reference);
    if (!result) throw new FocusNfeUnexpectedError('Status desconhecido na consulta');
    return result;
  }

  /**
   * Cancelamento (`DELETE /v2/nfe/{ref}` com `justificativa`), síncrono na SEFAZ.
   * O prazo não é conferido aqui: quem decide é a SEFAZ, e a recusa volta como `rejected`.
   */
  async cancel(input: {
    reference: string;
    environment: FiscalEnvironment;
    reason: string;
  }): Promise<CancellationResult> {
    assertHomologation(input.environment);
    const reason = input.reason.trim();
    if (reason.length < CANCEL_REASON_MIN || reason.length > CANCEL_REASON_MAX) {
      throw new Error(
        `A justificativa do cancelamento deve ter de ${CANCEL_REASON_MIN} a ${CANCEL_REASON_MAX} caracteres`,
      );
    }

    const res = await this.request('DELETE', `/nfe/${encodeURIComponent(input.reference)}`, {
      justificativa: reason,
    });
    if (res.status === 200) {
      const body = (await res.json()) as FocusNfeStatusBody;
      const sefaz = { sefazCode: str(body.status_sefaz), sefazMessage: str(body.mensagem_sefaz) };
      if (body.status === 'cancelado') {
        return { reference: input.reference, status: 'cancelled', ...sefaz };
      }
      if (body.status === 'erro_cancelamento') {
        return { reference: input.reference, status: 'rejected', ...sefaz };
      }
      throw new FocusNfeUnexpectedError('Status desconhecido no cancelamento');
    }
    if (res.status === 400 || res.status === 404 || res.status === 422) {
      // Recusado pela Focus (ex.: `nfe_nao_autorizada`): a nota não muda.
      const body = await readError(res);
      return {
        reference: input.reference,
        status: 'rejected',
        sefazCode: body.codigo ?? String(res.status),
        sefazMessage: errorMessage(body),
      };
    }
    throw new FocusNfeUnexpectedError(`Focus NFe respondeu ${res.status} no cancelamento`);
  }

  /**
   * Carta de correção (`POST /v2/nfe/{ref}/carta_correcao` com `correcao`), síncrona na
   * SEFAZ. Até 20 por nota e vale a última (documentação da Focus); o limite fica com quem chama.
   */
  async correct(input: {
    reference: string;
    environment: FiscalEnvironment;
    text: string;
  }): Promise<CorrectionResult> {
    assertHomologation(input.environment);
    const text = input.text.trim();
    if (text.length < CORRECTION_TEXT_MIN || text.length > CORRECTION_TEXT_MAX) {
      throw new Error(
        `A carta de correção deve ter de ${CORRECTION_TEXT_MIN} a ${CORRECTION_TEXT_MAX} caracteres`,
      );
    }

    const res = await this.request(
      'POST',
      `/nfe/${encodeURIComponent(input.reference)}/carta_correcao`,
      { correcao: text },
    );
    if (res.status === 200) {
      const body = (await res.json()) as FocusNfeStatusBody & {
        numero_carta_correcao?: number | string | null;
      };
      const sefaz = { sefazCode: str(body.status_sefaz), sefazMessage: str(body.mensagem_sefaz) };
      if (body.status === 'autorizado') {
        const n = Number(body.numero_carta_correcao);
        return {
          reference: input.reference,
          status: 'authorized',
          sequence: Number.isInteger(n) && n > 0 ? n : null,
          ...sefaz,
        };
      }
      if (body.status === 'erro_autorizacao') {
        return { reference: input.reference, status: 'rejected', sequence: null, ...sefaz };
      }
      throw new FocusNfeUnexpectedError('Status desconhecido na carta de correção');
    }
    if (res.status === 400 || res.status === 404 || res.status === 422) {
      const body = await readError(res);
      return {
        reference: input.reference,
        status: 'rejected',
        sequence: null,
        sefazCode: body.codigo ?? String(res.status),
        sefazMessage: errorMessage(body),
      };
    }
    throw new FocusNfeUnexpectedError(`Focus NFe respondeu ${res.status} na carta de correção`);
  }

  /** O webhook traz os mesmos dados da consulta, com o nosso `ref`. */
  parseWebhook(payload: unknown): IssuanceResult | null {
    if (!payload || typeof payload !== 'object') return null;
    const body = payload as FocusNfeStatusBody;
    if (typeof body.ref !== 'string' || !body.ref) return null;
    return toResult(body, body.ref);
  }

  private async request(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown) {
    const res = await this.fetch(`${FOCUS_NFE_HOMOLOGATION_URL}${path}`, {
      method,
      headers: {
        authorization: this.authorization,
        accept: 'application/json',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    if (res.status === 401) throw new FocusNfeAuthError();
    return res;
  }
}

function assertHomologation(environment: FiscalEnvironment): void {
  if (environment !== 'homologation') {
    throw new Error('A integração com a Focus NFe só emite em homologação');
  }
}

async function readError(res: Response): Promise<FocusNfeErrorBody> {
  try {
    return (await res.json()) as FocusNfeErrorBody;
  } catch {
    return {};
  }
}
