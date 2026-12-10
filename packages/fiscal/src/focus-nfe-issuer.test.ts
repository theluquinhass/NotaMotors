import { describe, expect, it } from 'vitest';
import {
  brasiliaDateTime,
  FocusNfeAuthError,
  FocusNfeIssuer,
  focusNfePayload,
  FocusNfeUnexpectedError,
} from './focus-nfe-issuer.js';
import type { SaleInvoiceDraft } from './issuer.js';

// Dados fictícios (LGPD). Os códigos são marcadores de teste, não códigos fiscais reais.
const invoice: SaleInvoiceDraft = {
  issuer: { cnpj: '12ABC34501DE35', stateRegistration: '200000000', uf: 'RN' },
  recipient: {
    kind: 'person',
    document: '52998224725',
    name: 'Comprador Fictício',
    stateRegistration: null,
    address: {
      street: 'Rua Fictícia',
      number: '100',
      district: 'Centro',
      city: 'Parelhas',
      cityIbgeCode: '2400000',
      uf: 'RN',
      postalCode: '59000000',
    },
  },
  vehicle: {
    description: 'Volkswagen Gol 1.0',
    chassis: '9BWZZZ377VT004251',
    renavam: '00639884962',
    plate: 'ABC1234',
    manufactureYear: 2019,
    modelYear: 2020,
    usedGood: true,
  },
  amount: 5_290_050,
  soldOn: '2026-12-01',
  codes: {
    operationNature: 'TESTE-NATUREZA',
    cfop: 'TESTE-CFOP',
    ncm: 'TESTE-NCM',
    icmsOrigin: 'TESTE-ORIG',
    icmsSituation: 'TESTE-ICMS',
    pisSituation: 'TESTE-PIS',
    cofinsSituation: 'TESTE-COFINS',
    ibsCbsSituation: 'TESTE-IBSCBS',
    ibsCbsClassification: 'TESTE-CCLASS',
    purpose: -1,
    finalConsumer: -2,
    buyerPresence: -3,
    freightMode: -4,
    recipientStateRegistrationIndicator: -5,
  },
};

const BASE = 'https://homologacao.focusnfe.com.br/v2';

interface Call {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

/** Focus NFe simulada: responde na ordem dada e guarda cada chamada. */
function fakeFocus(...responses: { status: number; body?: unknown }[]) {
  const calls: Call[] = [];
  const queue = [...responses];
  const fetchStub = (async (url: string, init: RequestInit) => {
    calls.push({
      method: init.method ?? 'GET',
      url,
      headers: init.headers as Record<string, string>,
      body: init.body ? (JSON.parse(init.body as string) as unknown) : undefined,
    });
    const next = queue.shift();
    if (!next) throw new Error('Chamada inesperada à Focus simulada');
    return new Response(next.body === undefined ? null : JSON.stringify(next.body), {
      status: next.status,
    });
  }) as unknown as typeof fetch;
  const issuer = new FocusNfeIssuer({
    token: 'token-ficticio',
    fetch: fetchStub,
    now: () => new Date('2026-12-09T18:04:05Z'),
  });
  return { issuer, calls };
}

const NOT_FOUND = {
  status: 404,
  body: { codigo: 'nao_encontrado', mensagem: 'Nota fiscal não encontrada.' },
};
const AUTHORIZED = {
  status: 200,
  body: {
    ref: 'nm-1',
    status: 'autorizado',
    status_sefaz: '100',
    mensagem_sefaz: 'Autorizado o uso da NF-e',
    chave_nfe: 'NFe24261212345678000195550010000000011000000014',
    numero: '1',
    serie: '1',
  },
};

const issue = (issuer: FocusNfeIssuer) =>
  issuer.issue({ reference: 'nm-1', environment: 'homologation', invoice });

describe('FocusNfeIssuer (homologação)', () => {
  it('checks the ref first, then posts to homologation with HTTP Basic (token as user)', async () => {
    const { issuer, calls } = fakeFocus(NOT_FOUND, {
      status: 202,
      body: { cnpj_emitente: '12ABC34501DE35', ref: 'nm-1', status: 'processando_autorizacao' },
    });

    expect(await issue(issuer)).toEqual({
      reference: 'nm-1',
      status: 'processing',
      accessKey: null,
      number: null,
      series: null,
      sefazCode: null,
      sefazMessage: null,
    });
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      `GET ${BASE}/nfe/nm-1`,
      `POST ${BASE}/nfe?ref=nm-1`,
    ]);
    expect(calls[1]!.headers.authorization).toBe(`Basic ${btoa('token-ficticio:')}`);
    expect(calls[1]!.headers['content-type']).toBe('application/json');
    expect(calls[1]!.body).toEqual(focusNfePayload(invoice, new Date('2026-12-09T18:04:05Z')));
  });

  it('sends every fiscal decision from the rules, never a default', () => {
    expect(focusNfePayload(invoice, new Date('2026-12-09T18:04:05Z'))).toEqual({
      natureza_operacao: 'TESTE-NATUREZA',
      data_emissao: '2026-12-09T15:04:05-03:00',
      tipo_documento: 1,
      finalidade_emissao: -1,
      local_destino: 1,
      consumidor_final: -2,
      presenca_comprador: -3,
      modalidade_frete: -4,
      cnpj_emitente: '12ABC34501DE35',
      inscricao_estadual_emitente: '200000000',
      nome_destinatario: 'Comprador Fictício',
      cpf_destinatario: '52998224725',
      indicador_inscricao_estadual_destinatario: -5,
      logradouro_destinatario: 'Rua Fictícia',
      numero_destinatario: '100',
      bairro_destinatario: 'Centro',
      municipio_destinatario: 'Parelhas',
      codigo_municipio_destinatario: '2400000',
      uf_destinatario: 'RN',
      cep_destinatario: '59000000',
      items: [
        {
          numero_item: 1,
          codigo_produto: '9BWZZZ377VT004251',
          descricao: 'Volkswagen Gol 1.0',
          cfop: 'TESTE-CFOP',
          codigo_ncm: 'TESTE-NCM',
          unidade_comercial: 'UN',
          quantidade_comercial: 1,
          valor_unitario_comercial: '52900.50',
          valor_bruto: '52900.50',
          icms_origem: 'TESTE-ORIG',
          icms_situacao_tributaria: 'TESTE-ICMS',
          pis_situacao_tributaria: 'TESTE-PIS',
          cofins_situacao_tributaria: 'TESTE-COFINS',
          ibs_cbs_situacao_tributaria: 'TESTE-IBSCBS',
          ibs_cbs_classificacao_tributaria: 'TESTE-CCLASS',
          bem_movel_usado: 1,
        },
      ],
    });
  });

  it('company buyer from another state: CNPJ, IE and interstate destination', () => {
    const payload = focusNfePayload(
      {
        ...invoice,
        recipient: {
          ...invoice.recipient,
          kind: 'company',
          document: '12ABC34501DE35',
          stateRegistration: '123456789',
          address: { ...invoice.recipient.address, uf: 'PB', cityIbgeCode: null, postalCode: null },
        },
        vehicle: { ...invoice.vehicle, usedGood: false },
      },
      new Date('2026-12-09T18:04:05Z'),
    );
    expect(payload).toMatchObject({
      cnpj_destinatario: '12ABC34501DE35',
      inscricao_estadual_destinatario: '123456789',
      local_destino: 2,
    });
    expect(payload).not.toHaveProperty('cpf_destinatario');
    expect(payload).not.toHaveProperty('codigo_municipio_destinatario');
    expect(payload).not.toHaveProperty('cep_destinatario');
    expect(payload.items[0]).not.toHaveProperty('bem_movel_usado');
  });

  it('an existing ref is never posted again: returns what Focus already has', async () => {
    const { issuer, calls } = fakeFocus(AUTHORIZED);
    expect(await issue(issuer)).toEqual({
      reference: 'nm-1',
      status: 'authorized',
      accessKey: '24261212345678000195550010000000011000000014',
      number: '1',
      series: '1',
      sefazCode: '100',
      sefazMessage: 'Autorizado o uso da NF-e',
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.method).toBe('GET');
  });

  it('pending_operation / already_processed on the post: asks again instead of resending', async () => {
    const { issuer, calls } = fakeFocus(
      NOT_FOUND,
      {
        status: 422,
        body: { codigo: 'already_processed', mensagem: 'A nota fiscal já foi autorizada.' },
      },
      AUTHORIZED,
    );
    expect((await issue(issuer)).status).toBe('authorized');
    expect(calls.map((c) => c.method)).toEqual(['GET', 'POST', 'GET']);
  });

  it('authorization error from SEFAZ is a rejection with its code and message', async () => {
    const { issuer } = fakeFocus(NOT_FOUND, {
      status: 201,
      body: {
        ref: 'nm-1',
        status: 'erro_autorizacao',
        status_sefaz: '539',
        mensagem_sefaz: 'Rejeição fictícia',
      },
    });
    expect(await issue(issuer)).toMatchObject({
      status: 'rejected',
      sefazCode: '539',
      sefazMessage: 'Rejeição fictícia',
      accessKey: null,
    });
  });

  it('a validation error (no note created) is a failure with the Focus details', async () => {
    const { issuer } = fakeFocus(NOT_FOUND, {
      status: 422,
      body: {
        codigo: 'erro_validacao_schema',
        mensagem: 'Erro na validação do Schema XML, verifique o detalhamento dos erros.',
        erros: [{ mensagem: 'Tipo documento não pode ser vazio', campo: 'tipo_documento' }],
      },
    });
    expect(await issue(issuer)).toMatchObject({
      status: 'failed',
      sefazCode: 'erro_validacao_schema',
      sefazMessage:
        'Erro na validação do Schema XML, verifique o detalhamento dos erros. | tipo_documento: Tipo documento não pode ser vazio',
    });
  });

  it('a wrong token or a server error throws: the request stays open, nothing is assumed', async () => {
    await expect(issue(fakeFocus({ status: 401 }).issuer)).rejects.toBeInstanceOf(
      FocusNfeAuthError,
    );
    await expect(issue(fakeFocus(NOT_FOUND, { status: 503 }).issuer)).rejects.toBeInstanceOf(
      FocusNfeUnexpectedError,
    );
    await expect(issue(fakeFocus({ status: 500 }).issuer)).rejects.toBeInstanceOf(
      FocusNfeUnexpectedError,
    );
  });

  it('refuses production without calling Focus', async () => {
    const { issuer, calls } = fakeFocus();
    await expect(
      issuer.issue({ reference: 'nm-1', environment: 'production', invoice }),
    ).rejects.toThrow('só emite em homologação');
    await expect(issuer.getStatus('nm-1', 'production')).rejects.toThrow('homologação');
    expect(calls).toEqual([]);
  });

  it('getStatus: null for an unknown ref', async () => {
    expect(await fakeFocus(NOT_FOUND).issuer.getStatus('nm-x', 'homologation')).toBeNull();
  });

  it('reads the webhook (same body as the query) and ignores what it does not handle', () => {
    const { issuer } = fakeFocus();
    expect(issuer.parseWebhook(AUTHORIZED.body)).toMatchObject({
      reference: 'nm-1',
      status: 'authorized',
      number: '1',
    });
    expect(issuer.parseWebhook({ ...AUTHORIZED.body, status: 'cancelado' })).toMatchObject({
      status: 'cancelled',
      accessKey: '24261212345678000195550010000000011000000014',
    });
    expect(issuer.parseWebhook({ ref: 'nm-1', status: 'outra_coisa' })).toBeNull();
    expect(issuer.parseWebhook({ status: 'autorizado' })).toBeNull();
    expect(issuer.parseWebhook('lixo')).toBeNull();
  });

  it('formats the emission time in Brasília with the offset', () => {
    expect(brasiliaDateTime(new Date('2026-01-01T02:30:00Z'))).toBe('2025-12-31T23:30:00-03:00');
  });

  it('requires a token', () => {
    expect(() => new FocusNfeIssuer({ token: '' })).toThrow('Token da Focus NFe');
  });

  describe('cancel', () => {
    const REASON = 'Venda desfeita a pedido do comprador';
    const cancel = (issuer: FocusNfeIssuer, reason = REASON) =>
      issuer.cancel({ reference: 'nm-1', environment: 'homologation', reason });

    it('sends DELETE /nfe/{ref} with the justification and reads "cancelado"', async () => {
      const { issuer, calls } = fakeFocus({
        status: 200,
        body: {
          status: 'cancelado',
          status_sefaz: '135',
          mensagem_sefaz: 'Evento registrado e vinculado a NF-e',
        },
      });
      expect(await cancel(issuer)).toEqual({
        reference: 'nm-1',
        status: 'cancelled',
        sefazCode: '135',
        sefazMessage: 'Evento registrado e vinculado a NF-e',
      });
      expect(calls).toEqual([
        expect.objectContaining({
          method: 'DELETE',
          url: `${BASE}/nfe/nm-1`,
          body: { justificativa: REASON },
        }),
      ]);
    });

    it('SEFAZ refusal ("erro_cancelamento") and Focus refusal (422) are rejections', async () => {
      const refused = fakeFocus({
        status: 200,
        body: {
          status: 'erro_cancelamento',
          status_sefaz: '501',
          mensagem_sefaz: 'Prazo fictício',
        },
      }).issuer;
      expect(await cancel(refused)).toMatchObject({ status: 'rejected', sefazCode: '501' });

      const notAuthorized = fakeFocus({
        status: 422,
        body: { codigo: 'nfe_nao_autorizada', mensagem: 'Nota fiscal não autorizada.' },
      }).issuer;
      expect(await cancel(notAuthorized)).toMatchObject({
        status: 'rejected',
        sefazCode: 'nfe_nao_autorizada',
        sefazMessage: 'Nota fiscal não autorizada.',
      });
    });

    it('checks the justification length (15 to 255) before calling Focus', async () => {
      const { issuer, calls } = fakeFocus();
      await expect(cancel(issuer, 'curta demais')).rejects.toThrow('de 15 a 255');
      await expect(cancel(issuer, 'x'.repeat(256))).rejects.toThrow('de 15 a 255');
      expect(calls).toEqual([]);
    });

    it('server error throws; production is refused', async () => {
      await expect(cancel(fakeFocus({ status: 503 }).issuer)).rejects.toBeInstanceOf(
        FocusNfeUnexpectedError,
      );
      const { issuer, calls } = fakeFocus();
      await expect(
        issuer.cancel({ reference: 'nm-1', environment: 'production', reason: REASON }),
      ).rejects.toThrow('homologação');
      expect(calls).toEqual([]);
    });

    it('the status query reports a cancelled note with its key', async () => {
      const { issuer } = fakeFocus({
        status: 200,
        body: { ...AUTHORIZED.body, status: 'cancelado' },
      });
      expect(await issuer.getStatus('nm-1', 'homologation')).toMatchObject({
        status: 'cancelled',
        number: '1',
      });
    });
  });

  describe('correct (carta de correção)', () => {
    const TEXT = 'Correção do complemento do endereço do destinatário';
    const correct = (issuer: FocusNfeIssuer, text = TEXT) =>
      issuer.correct({ reference: 'nm-1', environment: 'homologation', text });

    it('posts the text to /nfe/{ref}/carta_correcao and reads the letter number', async () => {
      const { issuer, calls } = fakeFocus({
        status: 200,
        body: {
          status: 'autorizado',
          status_sefaz: '135',
          mensagem_sefaz: 'Evento registrado e vinculado a NF-e',
          numero_carta_correcao: 2,
        },
      });
      expect(await correct(issuer)).toEqual({
        reference: 'nm-1',
        status: 'authorized',
        sequence: 2,
        sefazCode: '135',
        sefazMessage: 'Evento registrado e vinculado a NF-e',
      });
      expect(calls).toEqual([
        expect.objectContaining({
          method: 'POST',
          url: `${BASE}/nfe/nm-1/carta_correcao`,
          body: { correcao: TEXT },
        }),
      ]);
    });

    it('SEFAZ refusal and Focus refusal (400 nfe_nao_autorizada) are rejections', async () => {
      const refused = fakeFocus({
        status: 200,
        body: {
          status: 'erro_autorizacao',
          status_sefaz: '573',
          mensagem_sefaz: 'Recusa fictícia',
        },
      }).issuer;
      expect(await correct(refused)).toMatchObject({ status: 'rejected', sefazCode: '573' });

      const notAuthorized = fakeFocus({
        status: 400,
        body: { codigo: 'nfe_nao_autorizada', mensagem: 'Nota fiscal não autorizada.' },
      }).issuer;
      expect(await correct(notAuthorized)).toMatchObject({
        status: 'rejected',
        sefazCode: 'nfe_nao_autorizada',
      });
    });

    it('checks the length (15 to 1000) before calling Focus; 5xx throws; production refused', async () => {
      const { issuer, calls } = fakeFocus();
      await expect(correct(issuer, 'curta')).rejects.toThrow('de 15 a 1000');
      await expect(correct(issuer, 'x'.repeat(1001))).rejects.toThrow('de 15 a 1000');
      await expect(
        issuer.correct({ reference: 'nm-1', environment: 'production', text: TEXT }),
      ).rejects.toThrow('homologação');
      expect(calls).toEqual([]);
      await expect(correct(fakeFocus({ status: 502 }).issuer)).rejects.toBeInstanceOf(
        FocusNfeUnexpectedError,
      );
    });
  });
});
