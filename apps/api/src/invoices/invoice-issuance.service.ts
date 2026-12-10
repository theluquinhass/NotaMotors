import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  MAX_INVOICE_CORRECTIONS,
  moneyFromDecimal,
  type InvoiceCorrectionResponse,
  type SaleIssuanceResponse,
} from '@notamotors/shared';
import {
  type CancellationResult,
  type CorrectionResult,
  type IssuanceResult,
  type FiscalIssuer,
  type FiscalRules,
  type SaleInvoiceDraft,
} from '@notamotors/fiscal';
import { and, desc, eq, gte, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { AccessService } from '../access/access.service.js';
import type { AuthContext } from '../auth/auth-context.js';
import { isUuid } from '../common/uuid.js';
import type { Database } from '../db/client.js';
import { DATABASE } from '../db/database.module.js';
import { isUniqueViolation } from '../db/errors.js';
import {
  invoiceCorrections,
  invoiceIssuances,
  parties,
  sales,
  stockEntries,
  storeCertificates,
  storeTaxRegimes,
  stores,
  vehicles,
} from '../db/schema/index.js';
import { withTenant, type Tx } from '../db/tenant.js';
import { FISCAL_ISSUER, FISCAL_RULES } from './tokens.js';

/**
 * Durante o desenvolvimento, só homologação (CLAUDE.md). Produção fica bloqueada no código:
 * mudar isto exige decisão explícita e emissor real com certificado.
 */
const ENVIRONMENT = 'homologation' as const;

type IssuanceRow = typeof invoiceIssuances.$inferSelect;

export type IssuanceView = SaleIssuanceResponse;

function toView(row: IssuanceRow): IssuanceView {
  return {
    id: row.id,
    saleId: row.saleId,
    reference: row.reference,
    status: row.status,
    accessKey: row.accessKey,
    number: row.number,
    series: row.series,
    sefazCode: row.sefazCode,
    sefazMessage: row.sefazMessage,
    requestedAt: row.requestedAt.toISOString(),
    authorizedAt: row.authorizedAt?.toISOString() ?? null,
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    cancelReason: row.cancelReason,
    cancelSefazCode: row.cancelSefazCode,
    cancelSefazMessage: row.cancelSefazMessage,
  };
}

function toCorrectionView(row: typeof invoiceCorrections.$inferSelect): InvoiceCorrectionResponse {
  return {
    id: row.id,
    text: row.text,
    status: row.status,
    sequence: row.sequence,
    sefazCode: row.sefazCode,
    sefazMessage: row.sefazMessage,
    createdAt: row.createdAt.toISOString(),
  };
}

const ACTIVE = ['requested', 'processing', 'authorized'] as const;
/** Só pedidos ainda sem resposta final podem mudar (webhook repetido não muda nada). */
const OPEN = ['requested', 'processing'] as const;

/**
 * Pedido de NF-e de uma venda confirmada. Garantias:
 * - só com assinatura ativa (ou loja piloto liberada), cadastro fiscal completo e regras
 *   fiscais validadas por contador;
 * - a mesma venda nunca gera duas notas: um pedido ativo por venda (índice único) e a mesma
 *   referência reenviada ao provedor em caso de falha;
 * - a chamada ao provedor fica fora da transação (não segura trava no banco esperando a SEFAZ).
 */
@Injectable()
export class InvoiceIssuanceService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(FISCAL_ISSUER) private readonly issuer: FiscalIssuer,
    @Inject(FISCAL_RULES) private readonly rules: FiscalRules,
    private readonly access: AccessService,
  ) {}

  async request(auth: AuthContext, saleId: string): Promise<IssuanceView> {
    if (!isUuid(saleId)) throw new NotFoundException('Venda não encontrada');

    const access = await this.access.forStore(auth.storeId);
    if (access.status !== 'active' && access.status !== 'manual') {
      throw new ForbiddenException(
        'A emissão de nota exige assinatura ativa. No teste grátis, estoque e vendas funcionam, mas a nota não.',
      );
    }

    let prepared: { issuance: IssuanceRow; invoice: SaleInvoiceDraft };
    try {
      prepared = await withTenant(this.db, auth, (tx) => this.prepare(tx, auth, saleId));
    } catch (error) {
      // Dois pedidos ao mesmo tempo: o segundo bate no índice único e reaproveita o primeiro.
      if (isUniqueViolation(error, 'invoice_issuances_active_sale_uq')) {
        return withTenant(this.db, auth, async (tx) =>
          toView((await this.active(tx, auth, saleId))!),
        );
      }
      throw error;
    }

    const { issuance, invoice } = prepared;
    if (issuance.status === 'authorized') return toView(issuance);

    let result: IssuanceResult;
    try {
      // A mesma referência de antes: se a primeira tentativa chegou ao provedor, não vira outra nota.
      result = await this.issuer.issue({
        reference: issuance.reference,
        environment: ENVIRONMENT,
        invoice,
      });
    } catch {
      // Sem resposta (rede): o pedido fica "requested" e pode ser repetido com a mesma referência.
      return toView(issuance);
    }
    return toView(await this.apply(auth.storeId, result));
  }

  /** Último pedido da venda (o ativo, ou o mais recente rejeitado/falho). */
  latest(auth: AuthContext, saleId: string): Promise<IssuanceView | null> {
    if (!isUuid(saleId)) throw new NotFoundException('Venda não encontrada');
    return withTenant(this.db, auth, async (tx) => {
      const [row] = await tx
        .select()
        .from(invoiceIssuances)
        .where(and(eq(invoiceIssuances.storeId, auth.storeId), eq(invoiceIssuances.saleId, saleId)))
        .orderBy(desc(invoiceIssuances.requestedAt), desc(invoiceIssuances.id))
        .limit(1);
      return row ? toView(row) : null;
    });
  }

  /**
   * Aviso (webhook) do provedor. Chega sem loja no contexto: a loja vem da referência exata
   * (função SECURITY DEFINER) e o resto roda sob o RLS dela.
   *
   * O corpo do aviso não é tomado como verdade: dele só sai a referência, e só se ela existir
   * aqui. A situação gravada é a da consulta ao provedor, então um aviso forjado, atrasado ou
   * repetido não muda nada. Falha na consulta: lança erro e o pedido continua em aberto.
   */
  async applyWebhook(payload: unknown): Promise<IssuanceView | null> {
    const reference = this.issuer.parseWebhook(payload)?.reference;
    if (!reference) return null;
    const storeId = await withTenant(this.db, {}, async (tx) => {
      const { rows } = await tx.execute<{ store_id: string | null }>(
        sql`select app_issuance_store_by_reference(${reference}) as store_id`,
      );
      return rows[0]?.store_id ?? null;
    });
    if (!storeId) return null;
    const result = await this.issuer.getStatus(reference, ENVIRONMENT);
    if (!result) return null;
    if (result.status === 'cancelled') {
      // Cancelada fora daqui (ex.: no painel da Focus): registra sem motivo conhecido.
      return toView(
        await this.markCancelled(storeId, reference, 'Cancelada fora do NotaMotors', null),
      );
    }
    return toView(await this.apply(storeId, result));
  }

  /**
   * Cancela a NF-e autorizada da venda (só o dono, conferido na rota). O prazo é da SEFAZ:
   * a recusa dela fica gravada e a nota continua autorizada. Sem resposta do provedor, consulta
   * a nota antes de concluir qualquer coisa.
   */
  async cancel(auth: AuthContext, saleId: string, reason: string): Promise<IssuanceView> {
    if (!isUuid(saleId)) throw new NotFoundException('Venda não encontrada');
    const authorized = await withTenant(this.db, auth, async (tx) => {
      const [row] = await tx
        .select()
        .from(invoiceIssuances)
        .where(
          and(
            eq(invoiceIssuances.storeId, auth.storeId),
            eq(invoiceIssuances.saleId, saleId),
            eq(invoiceIssuances.status, 'authorized'),
          ),
        )
        .limit(1);
      return row;
    });
    if (!authorized) {
      throw new ConflictException('Esta venda não tem nota autorizada para cancelar');
    }

    let result: CancellationResult;
    try {
      result = await this.issuer.cancel({
        reference: authorized.reference,
        environment: ENVIRONMENT,
        reason,
      });
    } catch {
      // Sem resposta: a SEFAZ pode ter cancelado. Vale o que a consulta disser.
      const current = await this.issuer
        .getStatus(authorized.reference, ENVIRONMENT)
        .catch(() => null);
      if (current?.status === 'cancelled') {
        return toView(await this.markCancelled(auth.storeId, authorized.reference, reason, null));
      }
      throw new ServiceUnavailableException(
        'O provedor da nota não respondeu. Confira a situação e tente de novo em instantes',
      );
    }

    if (result.status === 'cancelled') {
      return toView(await this.markCancelled(auth.storeId, authorized.reference, reason, result));
    }
    // Recusado: a nota continua autorizada; a resposta da SEFAZ fica registrada.
    return withTenant(this.db, auth, async (tx) => {
      const [row] = await tx
        .update(invoiceIssuances)
        .set({ cancelSefazCode: result.sefazCode, cancelSefazMessage: result.sefazMessage })
        .where(
          and(
            eq(invoiceIssuances.storeId, auth.storeId),
            eq(invoiceIssuances.reference, authorized.reference),
          ),
        )
        .returning();
      return toView(row!);
    });
  }

  /** Cartas de correção da nota atual da venda (a mais antiga primeiro). */
  corrections(auth: AuthContext, saleId: string): Promise<InvoiceCorrectionResponse[]> {
    if (!isUuid(saleId)) throw new NotFoundException('Venda não encontrada');
    return withTenant(this.db, auth, async (tx) => {
      const issuance = await this.currentNote(tx, auth, saleId);
      if (!issuance) return [];
      const rows = await tx
        .select()
        .from(invoiceCorrections)
        .where(
          and(
            eq(invoiceCorrections.storeId, auth.storeId),
            eq(invoiceCorrections.issuanceId, issuance.id),
          ),
        )
        .orderBy(invoiceCorrections.createdAt, invoiceCorrections.id);
      return rows.map(toCorrectionView);
    });
  }

  /**
   * Envia uma carta de correção da nota autorizada da venda (só o dono, conferido na rota).
   * Até 20 autorizadas por nota. A resposta da SEFAZ (aceita ou recusada) fica gravada.
   * Sem resposta do provedor não há como conferir (a consulta não mostra as cartas): 503, e
   * repetir não faz mal, porque vale a última carta.
   */
  async correct(
    auth: AuthContext,
    saleId: string,
    text: string,
  ): Promise<InvoiceCorrectionResponse> {
    if (!isUuid(saleId)) throw new NotFoundException('Venda não encontrada');
    const issuance = await withTenant(this.db, auth, async (tx) => {
      const note = await this.currentNote(tx, auth, saleId);
      if (note?.status !== 'authorized') {
        throw new ConflictException('A carta de correção só vale para nota autorizada');
      }
      const [{ n } = { n: 0 }] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(invoiceCorrections)
        .where(
          and(
            eq(invoiceCorrections.storeId, auth.storeId),
            eq(invoiceCorrections.issuanceId, note.id),
            eq(invoiceCorrections.status, 'authorized'),
          ),
        );
      if (n >= MAX_INVOICE_CORRECTIONS) {
        throw new ConflictException(
          `Esta nota já tem ${MAX_INVOICE_CORRECTIONS} cartas de correção, o máximo permitido`,
        );
      }
      return note;
    });

    let result: CorrectionResult;
    try {
      result = await this.issuer.correct({
        reference: issuance.reference,
        environment: ENVIRONMENT,
        text,
      });
    } catch {
      throw new ServiceUnavailableException(
        'O provedor da nota não respondeu. A carta pode ter sido registrada; se reenviar, vale a última',
      );
    }

    return withTenant(this.db, auth, async (tx) => {
      const [row] = await tx
        .insert(invoiceCorrections)
        .values({
          storeId: auth.storeId,
          issuanceId: issuance.id,
          text,
          status: result.status,
          sequence: result.status === 'authorized' ? result.sequence : null,
          sefazCode: result.sefazCode,
          sefazMessage: result.sefazMessage,
          createdBy: auth.userId,
        })
        .returning();
      return toCorrectionView(row!);
    });
  }

  /** Nota mais recente da venda que chegou a ser autorizada (autorizada ou cancelada). */
  private currentNote(tx: Tx, auth: AuthContext, saleId: string) {
    return tx
      .select()
      .from(invoiceIssuances)
      .where(
        and(
          eq(invoiceIssuances.storeId, auth.storeId),
          eq(invoiceIssuances.saleId, saleId),
          inArray(invoiceIssuances.status, ['authorized', 'cancelled']),
        ),
      )
      .orderBy(desc(invoiceIssuances.requestedAt), desc(invoiceIssuances.id))
      .limit(1)
      .then((rows) => rows[0]);
  }

  /** Grava o cancelamento; só uma nota autorizada muda (repetido, não muda nada). */
  private markCancelled(
    storeId: string,
    reference: string,
    reason: string,
    result: CancellationResult | null,
  ): Promise<IssuanceRow> {
    return withTenant(this.db, { storeId }, async (tx) => {
      const [updated] = await tx
        .update(invoiceIssuances)
        .set({
          status: 'cancelled',
          cancelledAt: sql`now()`,
          cancelReason: reason,
          cancelSefazCode: result?.sefazCode ?? null,
          cancelSefazMessage: result?.sefazMessage ?? null,
        })
        .where(
          and(
            eq(invoiceIssuances.storeId, storeId),
            eq(invoiceIssuances.reference, reference),
            eq(invoiceIssuances.status, 'authorized'),
          ),
        )
        .returning();
      if (updated) return updated;
      const [current] = await tx
        .select()
        .from(invoiceIssuances)
        .where(
          and(eq(invoiceIssuances.storeId, storeId), eq(invoiceIssuances.reference, reference)),
        )
        .limit(1);
      if (!current) throw new NotFoundException('Pedido de nota não encontrado');
      return current;
    });
  }

  private active(tx: Tx, auth: AuthContext, saleId: string) {
    return tx
      .select()
      .from(invoiceIssuances)
      .where(
        and(
          eq(invoiceIssuances.storeId, auth.storeId),
          eq(invoiceIssuances.saleId, saleId),
          inArray(invoiceIssuances.status, [...ACTIVE]),
        ),
      )
      .limit(1)
      .then((rows) => rows[0]);
  }

  /** Confere tudo e grava (ou reaproveita) o pedido, numa transação com a venda travada. */
  private async prepare(
    tx: Tx,
    auth: AuthContext,
    saleId: string,
  ): Promise<{ issuance: IssuanceRow; invoice: SaleInvoiceDraft }> {
    const [row] = await tx
      .select({ sale: sales, entry: stockEntries, vehicle: vehicles, buyer: parties })
      .from(sales)
      .innerJoin(
        stockEntries,
        and(eq(stockEntries.storeId, sales.storeId), eq(stockEntries.id, sales.stockEntryId)),
      )
      .innerJoin(
        vehicles,
        and(eq(vehicles.storeId, stockEntries.storeId), eq(vehicles.id, stockEntries.vehicleId)),
      )
      .innerJoin(
        parties,
        and(eq(parties.storeId, sales.storeId), eq(parties.id, sales.buyerPartyId)),
      )
      .where(and(eq(sales.storeId, auth.storeId), eq(sales.id, saleId)))
      .for('update', { of: sales })
      .limit(1);
    if (!row) throw new NotFoundException('Venda não encontrada');
    if (row.sale.status !== 'confirmed') {
      throw new ConflictException('Só é possível emitir nota de uma venda confirmada');
    }
    // Uma venda, uma nota: se a nota já foi emitida fora do NotaMotors, não emite outra.
    if (row.sale.externalInvoiceKey) {
      throw new ConflictException(
        'Esta venda já tem a chave de uma nota emitida fora do NotaMotors. Para emitir aqui, apague a chave antes',
      );
    }

    const [store] = await tx.select().from(stores).where(eq(stores.id, auth.storeId)).limit(1);
    // O certificado é conferido na hora: `fiscal_status` não percebe sozinho que ele venceu.
    const [certificate] = store?.cnpj
      ? await tx
          .select({ id: storeCertificates.id })
          .from(storeCertificates)
          .where(
            and(
              eq(storeCertificates.storeId, auth.storeId),
              isNull(storeCertificates.deactivatedAt),
              eq(storeCertificates.cnpj, store.cnpj),
              lte(storeCertificates.validFrom, sql`now()`),
              sql`${storeCertificates.validTo} > now()`,
            ),
          )
          .limit(1)
      : [];
    if (
      store?.fiscalStatus !== 'complete' ||
      !store.cnpj ||
      !store.stateRegistration ||
      !store.uf ||
      !certificate
    ) {
      throw new UnprocessableEntityException(
        'Complete o cadastro fiscal da empresa (CNPJ, inscrição estadual e certificado digital) para emitir nota',
      );
    }

    const [regime] = await tx
      .select({ regime: storeTaxRegimes.regime })
      .from(storeTaxRegimes)
      .where(
        and(
          eq(storeTaxRegimes.storeId, auth.storeId),
          lte(storeTaxRegimes.validFrom, row.sale.soldOn),
          or(isNull(storeTaxRegimes.validTo), gte(storeTaxRegimes.validTo, row.sale.soldOn)),
        ),
      )
      .limit(1);

    // Veículo com RENAVAM já foi registrado: seminovo. Critério a confirmar com o contador
    // (docs/pendencias-contador.md, item 2).
    const usedGood = row.vehicle.renavam !== null;
    const rule = this.rules.codesFor({
      uf: store.uf,
      taxRegime: regime?.regime ?? null,
      usedGood,
      soldOn: row.sale.soldOn,
      buyer: { kind: row.buyer.kind, hasStateRegistration: row.buyer.stateRegistration !== null },
    });
    if (!rule.validated) throw new UnprocessableEntityException(rule.reason);

    // A NF-e exige o endereço do destinatário (logradouro, número, bairro, município e UF).
    const { street, number, district, city, uf } = row.buyer;
    if (!street || !number || !district || !city || !uf) {
      throw new UnprocessableEntityException(
        'Complete o endereço do comprador (rua, número, bairro, cidade e estado) para emitir nota',
      );
    }

    const invoice: SaleInvoiceDraft = {
      issuer: { cnpj: store.cnpj, stateRegistration: store.stateRegistration, uf: store.uf },
      recipient: {
        kind: row.buyer.kind,
        document: row.buyer.document ?? '',
        name: row.buyer.name,
        stateRegistration: row.buyer.stateRegistration,
        address: {
          street,
          number,
          district,
          city,
          cityIbgeCode: row.buyer.cityIbgeCode,
          uf,
          postalCode: row.buyer.postalCode,
        },
      },
      vehicle: {
        description: [row.vehicle.brand, row.vehicle.model, row.vehicle.version]
          .filter(Boolean)
          .join(' '),
        chassis: row.vehicle.chassis,
        renavam: row.vehicle.renavam,
        plate: row.vehicle.plate,
        manufactureYear: row.vehicle.manufactureYear,
        modelYear: row.vehicle.modelYear,
        usedGood,
      },
      amount: moneyFromDecimal(row.sale.price),
      soldOn: row.sale.soldOn,
      codes: rule.codes,
    };

    const existing = await this.active(tx, auth, saleId);
    if (existing) return { issuance: existing, invoice };

    const { rows } = await tx.execute<{ id: string }>(sql`select uuidv7() as id`);
    const [issuance] = await tx
      .insert(invoiceIssuances)
      .values({
        id: rows[0]!.id,
        storeId: auth.storeId,
        saleId,
        reference: `nm-${rows[0]!.id}`,
        provider: this.issuer.provider,
        environment: ENVIRONMENT,
        status: 'requested',
        createdBy: auth.userId,
      })
      .returning();
    return { issuance: issuance!, invoice };
  }

  /** Grava a resposta do provedor. Pedido já finalizado não muda (resposta repetida é ignorada). */
  private apply(storeId: string, result: IssuanceResult): Promise<IssuanceRow> {
    return withTenant(this.db, { storeId }, async (tx) => {
      const authorized = result.status === 'authorized';
      const [updated] = await tx
        .update(invoiceIssuances)
        .set({
          status: result.status,
          accessKey: authorized ? result.accessKey : null,
          number: result.number,
          series: result.series,
          sefazCode: result.sefazCode,
          sefazMessage: result.sefazMessage,
          authorizedAt: authorized ? sql`now()` : null,
        })
        .where(
          and(
            eq(invoiceIssuances.storeId, storeId),
            eq(invoiceIssuances.reference, result.reference),
            inArray(invoiceIssuances.status, [...OPEN]),
          ),
        )
        .returning();
      if (updated) return updated;
      const [current] = await tx
        .select()
        .from(invoiceIssuances)
        .where(
          and(
            eq(invoiceIssuances.storeId, storeId),
            eq(invoiceIssuances.reference, result.reference),
          ),
        )
        .limit(1);
      if (!current) throw new NotFoundException('Pedido de nota não encontrado');
      return current;
    });
  }
}
