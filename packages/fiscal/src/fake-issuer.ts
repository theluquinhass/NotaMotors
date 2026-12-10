import type {
  CancellationResult,
  CorrectionResult,
  FiscalEnvironment,
  FiscalIssuer,
  IssuanceResult,
  IssuerStatus,
  SaleInvoiceDraft,
} from './issuer.js';

type Outcome = Exclude<IssuerStatus, 'failed' | 'cancelled'> | 'network_error';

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

  /** O que a "SEFAZ" responde ao próximo cancelamento. */
  private cancelOutcome: 'cancelled' | 'rejected' | 'network_error' = 'cancelled';
  cancelCalls = 0;

  willCancel(outcome: 'cancelled' | 'rejected' | 'network_error'): void {
    this.cancelOutcome = outcome;
  }

  async cancel(input: {
    reference: string;
    environment: FiscalEnvironment;
    reason: string;
  }): Promise<CancellationResult> {
    if (input.environment !== 'homologation') {
      throw new Error('Emissor falso só aceita homologação');
    }
    const note = this.notes.get(input.reference);
    if (this.cancelOutcome === 'network_error') {
      // Simula a SEFAZ cancelando, mas a resposta se perdendo no caminho.
      if (note?.status === 'authorized')
        this.notes.set(input.reference, { ...note, status: 'cancelled' });
      throw new Error('Falha de rede simulada');
    }
    this.cancelCalls += 1;
    if (note?.status === 'cancelled') {
      return {
        reference: input.reference,
        status: 'cancelled',
        sefazCode: '135',
        sefazMessage: 'Já cancelada (simulado)',
      };
    }
    if (note?.status !== 'authorized' || this.cancelOutcome === 'rejected') {
      return {
        reference: input.reference,
        status: 'rejected',
        sefazCode: '999',
        sefazMessage: 'Cancelamento recusado (simulado)',
      };
    }
    this.notes.set(input.reference, { ...note, status: 'cancelled' });
    return {
      reference: input.reference,
      status: 'cancelled',
      sefazCode: '135',
      sefazMessage: 'Evento registrado e vinculado a NF-e (simulado)',
    };
  }

  /** O que a "SEFAZ" responde à próxima carta de correção. */
  private correctionOutcome: 'authorized' | 'rejected' | 'network_error' = 'authorized';
  private corrections = new Map<string, number>();

  willCorrect(outcome: 'authorized' | 'rejected' | 'network_error'): void {
    this.correctionOutcome = outcome;
  }

  async correct(input: {
    reference: string;
    environment: FiscalEnvironment;
    text: string;
  }): Promise<CorrectionResult> {
    if (input.environment !== 'homologation') {
      throw new Error('Emissor falso só aceita homologação');
    }
    if (this.correctionOutcome === 'network_error') throw new Error('Falha de rede simulada');
    const note = this.notes.get(input.reference);
    if (note?.status !== 'authorized' || this.correctionOutcome === 'rejected') {
      return {
        reference: input.reference,
        status: 'rejected',
        sequence: null,
        sefazCode: '999',
        sefazMessage: 'Carta de correção recusada (simulado)',
      };
    }
    const sequence = (this.corrections.get(input.reference) ?? 0) + 1;
    this.corrections.set(input.reference, sequence);
    return {
      reference: input.reference,
      status: 'authorized',
      sequence,
      sefazCode: '135',
      sefazMessage: 'Evento registrado e vinculado a NF-e (simulado)',
    };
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
