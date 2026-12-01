import type {
  FiscalEnvironment,
  FiscalIssuer,
  IssuanceResult,
  IssuerStatus,
  SaleInvoiceDraft,
} from './issuer.js';

type Outcome = Exclude<IssuerStatus, 'failed'> | 'network_error';

/**
 * Emissor falso para os testes: simula a SEFAZ sem rede nem certificado.
 * A mesma referência nunca gera duas notas; `calls` conta as notas criadas de fato.
 */
export class FakeFiscalIssuer implements FiscalIssuer {
  readonly provider = 'fake' as const;
  /** Quantas notas foram criadas (pedidos repetidos não contam). */
  calls = 0;
  private readonly notes = new Map<string, IssuanceResult>();
  private next = 1;

  constructor(private outcome: Outcome = 'authorized') {}

  /** Muda o que a "SEFAZ" responde nos próximos pedidos. */
  willRespond(outcome: Outcome): void {
    this.outcome = outcome;
  }

  async issue(input: {
    reference: string;
    environment: FiscalEnvironment;
    invoice: SaleInvoiceDraft;
  }): Promise<IssuanceResult> {
    if (input.environment !== 'homologation') {
      throw new Error('Emissor falso só aceita homologação');
    }
    const existing = this.notes.get(input.reference);
    if (existing) return existing;
    if (this.outcome === 'network_error') throw new Error('Falha de rede simulada');

    this.calls += 1;
    const result = this.result(input.reference, this.outcome);
    this.notes.set(input.reference, result);
    return result;
  }

  async getStatus(reference: string): Promise<IssuanceResult | null> {
    return this.notes.get(reference) ?? null;
  }

  /** O "webhook" do falso é o próprio resultado. */
  parseWebhook(payload: unknown): IssuanceResult | null {
    const p = payload as Partial<IssuanceResult> | null;
    return p && typeof p.reference === 'string' && typeof p.status === 'string'
      ? (p as IssuanceResult)
      : null;
  }

  /** Simula a SEFAZ terminando uma nota que estava em processamento. */
  finish(reference: string, status: 'authorized' | 'rejected'): IssuanceResult {
    const result = this.result(reference, status);
    this.notes.set(reference, result);
    return result;
  }

  private result(reference: string, status: Exclude<Outcome, 'network_error'>): IssuanceResult {
    const number = String(this.next++);
    if (status === 'authorized') {
      return {
        reference,
        status,
        // Chave fictícia (só dígitos), nunca de uma nota real.
        accessKey: number.padStart(44, '9'),
        number,
        series: '1',
        sefazCode: '100',
        sefazMessage: 'Autorizado o uso da NF-e (simulado)',
      };
    }
    if (status === 'rejected') {
      return {
        reference,
        status,
        accessKey: null,
        number: null,
        series: null,
        sefazCode: '999',
        sefazMessage: 'Rejeição simulada',
      };
    }
    return {
      reference,
      status,
      accessKey: null,
      number: null,
      series: null,
      sefazCode: null,
      sefazMessage: null,
    };
  }
}
