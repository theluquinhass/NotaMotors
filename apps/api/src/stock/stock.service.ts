import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  moneyFromDecimal,
  moneyToDecimal,
  sellerFiscalType,
  type RenaveDocumentsInput,
  type StockDocumentsInput,
  STOCK_PAGE_SIZE,
  type AcquisitionResponse,
  type PreparationCostInput,
  type StockEntryDetailResponse,
  type StockEntryResponse,
  type StockFilter,
  type StockListResponse,
  type StockPurchaseInput,
  type StockReleaseInput,
  type StockReserveInput,
  type StockStatus,
} from '@notamotors/shared';
import { and, asc, desc, eq, ne, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { AuthContext } from '../auth/auth-context.js';
import { requireOwner } from '../auth/require-owner.js';
import { isUuid } from '../common/uuid.js';
import type { Database } from '../db/client.js';
import { SECRET_BOX, type Sealer } from '../crypto/secret-box.js';
import { DATABASE } from '../db/database.module.js';
import { isUniqueViolation } from '../db/errors.js';
import {
  acquisitions,
  parties,
  preparationCosts,
  statusEvents,
  stockEntries,
  vehicles,
} from '../db/schema/index.js';
import { withTenant, type Tx } from '../db/tenant.js';
import {
  rethrowVehicleDuplicate,
  toVehicleResponse,
  vehicleSearchFilter,
} from '../vehicles/vehicles.service.js';

const NOT_FOUND = 'Veículo não encontrado no estoque';
const ALREADY_IN_STOCK = 'Este veículo já está no estoque';
const COST_NOT_FOUND = 'Custo não encontrado';
const COSTS_LOCKED = 'Veículo vendido: os custos não podem mais ser alterados';
const DOCUMENTS_LOCKED = 'Veículo vendido: os dados do RENAVE não podem mais ser alterados';

const sellers = alias(parties, 'seller');
const suppliers = alias(parties, 'supplier');
const reservedParties = alias(parties, 'reserved_party');

/** Erro de validação que depende do banco (vendedor, veículo, datas), no campo certo. */
function invalid(field: string, message: string): never {
  throw new UnprocessableEntityException({ message, fields: { [field]: [message] } });
}

/** Dia de hoje no Brasil (AAAA-MM-DD), pelo relógio do banco, nunca pelo do navegador. */
async function todayInBrazil(tx: Tx): Promise<string> {
  const { rows } = await tx.execute<{ today: string }>(
    sql`select to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as today`,
  );
  return rows[0]!.today;
}

const nullableMoney = (v: string | null) => (v === null ? null : moneyFromDecimal(v));

/** Agora no Brasil: dia (AAAA-MM-DD) e minuto (AAAA-MM-DDTHH:MM), pelo relógio do banco. */
async function nowInBrazil(tx: Tx): Promise<{ today: string; minute: string }> {
  const { rows } = await tx.execute<{ today: string; minute: string }>(
    sql`select to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as today,
      to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD"T"HH24:MI') as minute`,
  );
  return rows[0]!;
}

/** Datas dos documentos do RENAVE não podem estar no futuro. */
async function checkDocumentDates(tx: Tx, d: RenaveDocumentsInput, prefix: string): Promise<void> {
  if (!d.sellerSignedAt && !d.entryCheckOn) return;
  const { today, minute } = await nowInBrazil(tx);
  if (d.sellerSignedAt && d.sellerSignedAt > (d.sellerSignedAt.length > 10 ? minute : today)) {
    invalid(`${prefix}sellerSignedAt`, 'A assinatura não pode ser no futuro');
  }
  if (d.entryCheckOn && d.entryCheckOn > today) {
    invalid(`${prefix}entryCheckOn`, 'A data não pode ser no futuro');
  }
}

/** Contexto da criptografia: o código só abre na mesma loja e na mesma entrada de estoque. */
export const crvSecurityCodeContext = (storeId: string, stockEntryId: string) =>
  `acquisitions:${storeId}:${stockEntryId}:crv_security_code`;

/** Colunas dos documentos do RENAVE; a hora digitada é do Brasil, gravada em UTC. */
function documentValues(
  d: RenaveDocumentsInput,
  box: Sealer,
  storeId: string,
  stockEntryId: string,
) {
  return {
    crvNumber: d.crvNumber,
    crvSecurityCodeEncrypted: d.crvSecurityCode
      ? box.seal(
          Buffer.from(d.crvSecurityCode, 'utf8'),
          crvSecurityCodeContext(storeId, stockEntryId),
        )
      : null,
    sellerSignatureKind: d.sellerSignatureKind,
    sellerSignedAt: d.sellerSignedAt
      ? sql`(${d.sellerSignedAt})::timestamp at time zone 'America/Sao_Paulo'`
      : null,
    entryCheckKind: d.entryCheckKind,
    entryCheckReference: d.entryCheckReference,
    entryCheckOn: d.entryCheckOn,
  };
}

/** O vendedor vê só o valor do veículo: compra, custos e custo total ficam com o dono. */
function forViewer<T extends StockEntryResponse>(auth: AuthContext, entry: T): T {
  if (auth.role === 'owner') return entry;
  return {
    ...entry,
    acquisition: entry.acquisition
      ? {
          ...entry.acquisition,
          amount: null,
          presumedCreditAmount: null,
          documents: { ...entry.acquisition.documents, crvSecurityCode: null },
        }
      : null,
    preparationTotal: null,
    totalCost: null,
    ...('costs' in entry ? { costs: [] } : {}),
  };
}

@Injectable()
export class StockService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(SECRET_BOX) private readonly box: Sealer,
  ) {}

  /** Entradas com veículo, compra, vendedor e reserva, num select só. */
  private selectEntries(tx: Tx, where: SQL | undefined) {
    return tx
      .select({
        entry: stockEntries,
        vehicle: vehicles,
        acquisition: acquisitions,
        seller: { id: sellers.id, name: sellers.name },
        // Hora da assinatura no horário do Brasil, no mesmo formato da entrada.
        sellerSignedLocal: sql<string | null>`to_char(${acquisitions.sellerSignedAt}
          at time zone 'America/Sao_Paulo', 'YYYY-MM-DD"T"HH24:MI')`,
        reservedParty: { id: reservedParties.id, name: reservedParties.name },
        // Soma calculada na leitura; NUMERIC como texto para não passar por float.
        preparationTotal: sql<string>`coalesce((
          select sum(${preparationCosts.amount}) from ${preparationCosts}
          where ${preparationCosts.storeId} = ${stockEntries.storeId}
            and ${preparationCosts.stockEntryId} = ${stockEntries.id}
        ), 0)::text`,
      })
      .from(stockEntries)
      .innerJoin(
        vehicles,
        and(eq(vehicles.storeId, stockEntries.storeId), eq(vehicles.id, stockEntries.vehicleId)),
      )
      .leftJoin(
        acquisitions,
        and(
          eq(acquisitions.storeId, stockEntries.storeId),
          eq(acquisitions.stockEntryId, stockEntries.id),
        ),
      )
      .leftJoin(
        sellers,
        and(eq(sellers.storeId, acquisitions.storeId), eq(sellers.id, acquisitions.sellerPartyId)),
      )
      .leftJoin(
        reservedParties,
        and(
          eq(reservedParties.storeId, stockEntries.storeId),
          eq(reservedParties.id, stockEntries.reservedPartyId),
        ),
      )
      .where(where);
  }

  private toResponse(
    auth: AuthContext,
    row: Awaited<ReturnType<StockService['selectEntries']>>[number],
  ): StockEntryResponse {
    const { entry, vehicle, acquisition: a, seller, reservedParty, sellerSignedLocal } = row;
    const preparationTotal = moneyFromDecimal(row.preparationTotal);
    const acquisition: AcquisitionResponse | null =
      a && seller
        ? {
            id: a.id,
            kind: a.kind,
            seller,
            sellerFiscalType: a.sellerFiscalType,
            acquiredOn: a.acquiredOn,
            amount: moneyFromDecimal(a.amount),
            invoiceKey: a.invoiceKey,
            invoiceNumber: a.invoiceNumber,
            invoiceSeries: a.invoiceSeries,
            invoiceIssuer: a.invoiceIssuer,
            presumedCreditAmount: nullableMoney(a.presumedCreditAmount),
            presumedCreditValidated: a.presumedCreditValidated,
            notes: a.notes,
            documents: {
              crvNumber: a.crvNumber,
              // Só o dono vê o código: para o vendedor ele nem é decifrado.
              crvSecurityCode:
                auth.role === 'owner' && a.crvSecurityCodeEncrypted
                  ? this.box
                      .open(
                        a.crvSecurityCodeEncrypted,
                        crvSecurityCodeContext(a.storeId, a.stockEntryId),
                      )
                      .toString('utf8')
                  : null,
              hasCrvSecurityCode: a.crvSecurityCodeEncrypted !== null,
              sellerSignatureKind: a.sellerSignatureKind,
              sellerSignedAt:
                sellerSignedLocal && a.sellerSignatureKind === 'notarized'
                  ? sellerSignedLocal.slice(0, 10)
                  : sellerSignedLocal,
              entryCheckKind: a.entryCheckKind,
              entryCheckReference: a.entryCheckReference,
              entryCheckOn: a.entryCheckOn,
            },
          }
        : null;
    return {
      id: entry.id,
      status: entry.status,
      entryDate: entry.entryDate,
      entryKm: entry.entryKm,
      askingPrice: nullableMoney(entry.askingPrice),
      reservedParty,
      reservedUntil: entry.reservedUntil,
      vehicle: toVehicleResponse(vehicle),
      acquisition,
      preparationTotal,
      totalCost: (acquisition?.amount ?? 0) + preparationTotal,
      createdAt: entry.createdAt.toISOString(),
      updatedAt: entry.updatedAt.toISOString(),
    };
  }

  /** Lista da loja, entradas mais recentes primeiro. Padrão: em estoque (disponível ou reservado). */
  list(
    auth: AuthContext,
    filter: StockFilter,
    q: string,
    page: number,
  ): Promise<StockListResponse> {
    return withTenant(this.db, auth, async (tx) => {
      const statusFilter =
        filter === 'all'
          ? undefined
          : filter === 'open'
            ? ne(stockEntries.status, 'sold')
            : eq(stockEntries.status, filter);
      const where = and(
        eq(stockEntries.storeId, auth.storeId),
        statusFilter,
        vehicleSearchFilter(q),
      );

      const [rows, [count]] = await Promise.all([
        this.selectEntries(tx, where)
          .orderBy(desc(stockEntries.entryDate), desc(stockEntries.id))
          .limit(STOCK_PAGE_SIZE)
          .offset((page - 1) * STOCK_PAGE_SIZE),
        tx
          .select({ n: sql<number>`count(*)::int` })
          .from(stockEntries)
          .innerJoin(
            vehicles,
            and(
              eq(vehicles.storeId, stockEntries.storeId),
              eq(vehicles.id, stockEntries.vehicleId),
            ),
          )
          .where(where),
      ]);

      return {
        items: rows.map((r) => forViewer(auth, this.toResponse(auth, r))),
        total: count!.n,
        page,
        pageSize: STOCK_PAGE_SIZE,
      };
    });
  }

  get(auth: AuthContext, id: string): Promise<StockEntryDetailResponse> {
    if (!isUuid(id)) throw new NotFoundException(NOT_FOUND);
    return withTenant(this.db, auth, (tx) => this.loadDetail(tx, auth, id));
  }

  private async loadDetail(
    tx: Tx,
    auth: AuthContext,
    id: string,
  ): Promise<StockEntryDetailResponse> {
    const [row] = await this.selectEntries(
      tx,
      and(eq(stockEntries.storeId, auth.storeId), eq(stockEntries.id, id)),
    ).limit(1);
    if (!row) throw new NotFoundException(NOT_FOUND);
    const events = await tx
      .select()
      .from(statusEvents)
      .where(and(eq(statusEvents.storeId, auth.storeId), eq(statusEvents.stockEntryId, id)))
      .orderBy(asc(statusEvents.occurredAt), asc(statusEvents.id));
    const costs = await tx
      .select({ cost: preparationCosts, supplier: { id: suppliers.id, name: suppliers.name } })
      .from(preparationCosts)
      .leftJoin(
        suppliers,
        and(
          eq(suppliers.storeId, preparationCosts.storeId),
          eq(suppliers.id, preparationCosts.supplierPartyId),
        ),
      )
      .where(and(eq(preparationCosts.storeId, auth.storeId), eq(preparationCosts.stockEntryId, id)))
      .orderBy(asc(preparationCosts.incurredOn), asc(preparationCosts.id));
    return forViewer(auth, {
      ...this.toResponse(auth, row),
      costs: costs.map(({ cost: c, supplier }) => ({
        id: c.id,
        category: c.category,
        description: c.description,
        amount: moneyFromDecimal(c.amount),
        incurredOn: c.incurredOn,
        supplier,
        notes: c.notes,
        createdAt: c.createdAt.toISOString(),
        updatedAt: c.updatedAt.toISOString(),
      })),
      events: events.map((e) => ({
        id: e.id,
        fromStatus: e.fromStatus,
        toStatus: e.toStatus,
        occurredAt: e.occurredAt.toISOString(),
        note: e.note,
      })),
    });
  }

  /**
   * Entrada por compra, numa transação só: veículo (novo ou já cadastrado), entrada de estoque,
   * compra com a cópia do tipo fiscal do vendedor e o primeiro evento do histórico.
   */
  async purchase(auth: AuthContext, input: StockPurchaseInput): Promise<StockEntryDetailResponse> {
    requireOwner(auth, 'dar entrada por compra');
    try {
      return await withTenant(this.db, auth, async (tx) => {
        // Datas comparadas com o dia de hoje no Brasil, pelo relógio do banco.
        const [{ today }] = (
          await tx.execute<{ today: string }>(
            sql`select to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as today`,
          )
        ).rows as [{ today: string }];
        if (input.acquiredOn > today) {
          invalid('acquiredOn', 'A data da compra não pode ser no futuro');
        }
        if (input.entryDate > today) {
          invalid('entryDate', 'A data de entrada não pode ser no futuro');
        }
        await checkDocumentDates(tx, input.documents, 'documents.');

        const [seller] = await tx
          .select()
          .from(parties)
          .where(and(eq(parties.storeId, auth.storeId), eq(parties.id, input.sellerPartyId)))
          .limit(1);
        if (!seller) invalid('sellerPartyId', 'Vendedor não encontrado');
        const fiscal = sellerFiscalType(seller);
        if (!fiscal.ok) invalid('sellerPartyId', fiscal.message);

        let vehicleId = input.vehicleId;
        if (vehicleId) {
          const [existing] = await tx
            .select({ id: vehicles.id })
            .from(vehicles)
            .where(and(eq(vehicles.storeId, auth.storeId), eq(vehicles.id, vehicleId)))
            .limit(1);
          if (!existing) invalid('vehicleId', 'Veículo não encontrado');
        } else {
          const [created] = await tx
            .insert(vehicles)
            .values({ ...input.vehicle!, storeId: auth.storeId, createdBy: auth.userId })
            .returning({ id: vehicles.id });
          vehicleId = created!.id;
        }

        const [entry] = await tx
          .insert(stockEntries)
          .values({
            storeId: auth.storeId,
            vehicleId,
            status: 'available',
            entryDate: input.entryDate,
            entryKm: input.entryKm,
            askingPrice: input.askingPrice === null ? null : moneyToDecimal(input.askingPrice),
            createdBy: auth.userId,
          })
          .returning({ id: stockEntries.id });

        await tx.insert(acquisitions).values({
          storeId: auth.storeId,
          stockEntryId: entry!.id,
          kind: 'purchase',
          sellerPartyId: seller.id,
          sellerFiscalType: fiscal.type,
          acquiredOn: input.acquiredOn,
          amount: moneyToDecimal(input.amount),
          invoiceKey: input.invoiceKey,
          invoiceNumber: input.invoiceNumber,
          invoiceSeries: input.invoiceSeries,
          invoiceIssuer: input.invoiceIssuer,
          notes: input.notes,
          ...documentValues(input.documents, this.box, auth.storeId, entry!.id),
          createdBy: auth.userId,
        });

        await tx.insert(statusEvents).values({
          storeId: auth.storeId,
          stockEntryId: entry!.id,
          fromStatus: null,
          toStatus: 'available',
          note: 'Entrada por compra',
          createdBy: auth.userId,
        });

        return this.loadDetail(tx, auth, entry!.id);
      });
    } catch (error) {
      if (isUniqueViolation(error, 'stock_entries_open_vehicle_uq')) {
        throw new ConflictException(ALREADY_IN_STOCK);
      }
      rethrowVehicleDuplicate(error);
    }
  }

  /** Reserva um veículo disponível para uma pessoa da loja. */
  reserve(
    auth: AuthContext,
    id: string,
    input: StockReserveInput,
  ): Promise<StockEntryDetailResponse> {
    if (!isUuid(id)) throw new NotFoundException(NOT_FOUND);
    return withTenant(this.db, auth, async (tx) => {
      const [party] = await tx
        .select({ id: parties.id })
        .from(parties)
        .where(and(eq(parties.storeId, auth.storeId), eq(parties.id, input.partyId)))
        .limit(1);
      if (!party) invalid('partyId', 'Pessoa não encontrada');
      if (input.until && input.until < (await todayInBrazil(tx))) {
        invalid('until', 'O prazo da reserva não pode ser no passado');
      }
      await this.changeStatus(tx, auth, id, 'available', 'reserved', input.note, {
        reservedPartyId: party.id,
        reservedUntil: input.until,
      });
      return this.loadDetail(tx, auth, id);
    });
  }

  /** Libera a reserva: o veículo volta a ficar disponível. */
  release(
    auth: AuthContext,
    id: string,
    input: StockReleaseInput,
  ): Promise<StockEntryDetailResponse> {
    if (!isUuid(id)) throw new NotFoundException(NOT_FOUND);
    return withTenant(this.db, auth, async (tx) => {
      await this.changeStatus(tx, auth, id, 'reserved', 'available', input.note, {
        reservedPartyId: null,
        reservedUntil: null,
      });
      return this.loadDetail(tx, auth, id);
    });
  }

  /**
   * Troca de status com o histórico na mesma transação. O UPDATE só acontece se o status
   * atual for o esperado, então duas pessoas clicando ao mesmo tempo não reservam duas vezes.
   */
  private async changeStatus(
    tx: Tx,
    auth: AuthContext,
    id: string,
    from: StockStatus,
    to: StockStatus,
    note: string | null,
    reservation: { reservedPartyId: string | null; reservedUntil: string | null },
  ): Promise<void> {
    const [updated] = await tx
      .update(stockEntries)
      .set({ status: to, ...reservation })
      .where(
        and(
          eq(stockEntries.storeId, auth.storeId),
          eq(stockEntries.id, id),
          eq(stockEntries.status, from),
        ),
      )
      .returning({ id: stockEntries.id });
    if (!updated) {
      const [current] = await tx
        .select({ status: stockEntries.status })
        .from(stockEntries)
        .where(and(eq(stockEntries.storeId, auth.storeId), eq(stockEntries.id, id)))
        .limit(1);
      if (!current) throw new NotFoundException(NOT_FOUND);
      throw new ConflictException(
        from === 'available'
          ? 'Só é possível reservar um veículo disponível'
          : 'Este veículo não está reservado',
      );
    }
    await tx.insert(statusEvents).values({
      storeId: auth.storeId,
      stockEntryId: id,
      fromStatus: from,
      toStatus: to,
      note,
      createdBy: auth.userId,
    });
  }

  /**
   * Trava a entrada (FOR UPDATE) e confere que ainda não foi vendida. Custos: a venda usa o
   * custo total na margem. Documentos do RENAVE: a venda é registrada com eles.
   */
  private async lockUnsoldEntry(
    tx: Tx,
    auth: AuthContext,
    entryId: string,
    soldMessage: string,
  ): Promise<void> {
    const [entry] = await tx
      .select({ status: stockEntries.status })
      .from(stockEntries)
      .where(and(eq(stockEntries.storeId, auth.storeId), eq(stockEntries.id, entryId)))
      .for('update')
      .limit(1);
    if (!entry) throw new NotFoundException(NOT_FOUND);
    if (entry.status === 'sold') {
      throw new ConflictException(soldMessage);
    }
  }

  /** Fornecedor da loja e data que não está no futuro. */
  private async checkCostInput(tx: Tx, auth: AuthContext, input: PreparationCostInput) {
    if (input.incurredOn > (await todayInBrazil(tx))) {
      invalid('incurredOn', 'A data do custo não pode ser no futuro');
    }
    if (input.supplierPartyId) {
      const [supplier] = await tx
        .select({ id: parties.id })
        .from(parties)
        .where(and(eq(parties.storeId, auth.storeId), eq(parties.id, input.supplierPartyId)))
        .limit(1);
      if (!supplier) invalid('supplierPartyId', 'Fornecedor não encontrado');
    }
  }

  private costValues(input: PreparationCostInput) {
    return {
      category: input.category,
      description: input.description,
      amount: moneyToDecimal(input.amount),
      incurredOn: input.incurredOn,
      supplierPartyId: input.supplierPartyId,
      notes: input.notes,
    };
  }

  addCost(
    auth: AuthContext,
    entryId: string,
    input: PreparationCostInput,
  ): Promise<StockEntryDetailResponse> {
    requireOwner(auth, 'lançar custos de preparação');
    if (!isUuid(entryId)) throw new NotFoundException(NOT_FOUND);
    return withTenant(this.db, auth, async (tx) => {
      await this.lockUnsoldEntry(tx, auth, entryId, COSTS_LOCKED);
      await this.checkCostInput(tx, auth, input);
      await tx.insert(preparationCosts).values({
        ...this.costValues(input),
        storeId: auth.storeId,
        stockEntryId: entryId,
        createdBy: auth.userId,
      });
      return this.loadDetail(tx, auth, entryId);
    });
  }

  updateCost(
    auth: AuthContext,
    entryId: string,
    costId: string,
    input: PreparationCostInput,
  ): Promise<StockEntryDetailResponse> {
    requireOwner(auth, 'lançar custos de preparação');
    if (!isUuid(entryId)) throw new NotFoundException(NOT_FOUND);
    if (!isUuid(costId)) throw new NotFoundException(COST_NOT_FOUND);
    return withTenant(this.db, auth, async (tx) => {
      await this.lockUnsoldEntry(tx, auth, entryId, COSTS_LOCKED);
      await this.checkCostInput(tx, auth, input);
      const [updated] = await tx
        .update(preparationCosts)
        .set(this.costValues(input))
        .where(this.costWhere(auth, entryId, costId))
        .returning({ id: preparationCosts.id });
      if (!updated) throw new NotFoundException(COST_NOT_FOUND);
      return this.loadDetail(tx, auth, entryId);
    });
  }

  removeCost(
    auth: AuthContext,
    entryId: string,
    costId: string,
  ): Promise<StockEntryDetailResponse> {
    requireOwner(auth, 'lançar custos de preparação');
    if (!isUuid(entryId)) throw new NotFoundException(NOT_FOUND);
    if (!isUuid(costId)) throw new NotFoundException(COST_NOT_FOUND);
    return withTenant(this.db, auth, async (tx) => {
      await this.lockUnsoldEntry(tx, auth, entryId, COSTS_LOCKED);
      const [deleted] = await tx
        .delete(preparationCosts)
        .where(this.costWhere(auth, entryId, costId))
        .returning({ id: preparationCosts.id });
      if (!deleted) throw new NotFoundException(COST_NOT_FOUND);
      return this.loadDetail(tx, auth, entryId);
    });
  }

  /**
   * Nota de entrada e documentos do RENAVE da compra (ou troca) desta entrada.
   * Substitui todos de uma vez.
   */
  updateDocuments(
    auth: AuthContext,
    entryId: string,
    input: StockDocumentsInput,
  ): Promise<StockEntryDetailResponse> {
    requireOwner(auth, 'preencher os dados do RENAVE');
    if (!isUuid(entryId)) throw new NotFoundException(NOT_FOUND);
    return withTenant(this.db, auth, async (tx) => {
      await this.lockUnsoldEntry(tx, auth, entryId, DOCUMENTS_LOCKED);
      await checkDocumentDates(tx, input, '');
      const [updated] = await tx
        .update(acquisitions)
        .set({
          invoiceKey: input.invoiceKey,
          invoiceNumber: input.invoiceNumber,
          invoiceSeries: input.invoiceSeries,
          invoiceIssuer: input.invoiceIssuer,
          ...documentValues(input, this.box, auth.storeId, entryId),
        })
        .where(and(eq(acquisitions.storeId, auth.storeId), eq(acquisitions.stockEntryId, entryId)))
        .returning({ id: acquisitions.id });
      if (!updated) throw new NotFoundException(NOT_FOUND);
      return this.loadDetail(tx, auth, entryId);
    });
  }

  private costWhere(auth: AuthContext, entryId: string, costId: string) {
    return and(
      eq(preparationCosts.storeId, auth.storeId),
      eq(preparationCosts.stockEntryId, entryId),
      eq(preparationCosts.id, costId),
    );
  }
}
