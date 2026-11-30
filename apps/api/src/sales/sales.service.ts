import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  formatBrl,
  moneyFromDecimal,
  moneyToDecimal,
  SALES_PAGE_SIZE,
  type SaleCancelInput,
  type SaleCreateInput,
  type SaleFilter,
  type SaleInvoiceInput,
  type SaleListResponse,
  type SaleResponse,
  type SaleUpdateInput,
} from '@notamotors/shared';
import { and, asc, desc, eq, ilike, inArray, ne, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { AuthContext } from '../auth/auth-context.js';
import { requireOwner } from '../auth/require-owner.js';
import { likeLiteral } from '../common/like.js';
import { isUuid } from '../common/uuid.js';
import type { Database } from '../db/client.js';
import { DATABASE } from '../db/database.module.js';
import { isUniqueViolation } from '../db/errors.js';
import {
  acquisitions,
  memberships,
  parties,
  preparationCosts,
  salePayments,
  sales,
  statusEvents,
  stockEntries,
  users,
  vehicles,
} from '../db/schema/index.js';
import { withTenant, type Tx } from '../db/tenant.js';
import { vehicleSearchFilter } from '../vehicles/vehicles.service.js';

const NOT_FOUND = 'Venda não encontrada';
const OPEN_SALE_EXISTS = 'Já existe uma venda em aberto para este veículo';

const buyers = alias(parties, 'buyer');
const reservedParties = alias(parties, 'reserved_party');

function invalid(field: string, message: string): never {
  throw new UnprocessableEntityException({ message, fields: { [field]: [message] } });
}

/** Dia de hoje no Brasil (AAAA-MM-DD), pelo relógio do banco. */
async function todayInBrazil(tx: Tx): Promise<string> {
  const { rows } = await tx.execute<{ today: string }>(
    sql`select to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as today`,
  );
  return rows[0]!.today;
}

@Injectable()
export class SalesService {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  private selectSales(tx: Tx, where: SQL | undefined) {
    return tx
      .select({
        sale: sales,
        entry: {
          id: stockEntries.id,
          status: stockEntries.status,
        },
        reservedParty: { id: reservedParties.id, name: reservedParties.name },
        // Custo total da entrada (compra + preparação), em NUMERIC como texto.
        totalCost: sql<string>`(
          coalesce((select ${acquisitions.amount} from ${acquisitions}
            where ${acquisitions.storeId} = ${stockEntries.storeId}
              and ${acquisitions.stockEntryId} = ${stockEntries.id}), 0)
          + coalesce((select sum(${preparationCosts.amount}) from ${preparationCosts}
            where ${preparationCosts.storeId} = ${stockEntries.storeId}
              and ${preparationCosts.stockEntryId} = ${stockEntries.id}), 0)
        )::text`,
        vehicle: {
          id: vehicles.id,
          brand: vehicles.brand,
          model: vehicles.model,
          version: vehicles.version,
          plate: vehicles.plate,
          manufactureYear: vehicles.manufactureYear,
          modelYear: vehicles.modelYear,
        },
        buyer: { id: buyers.id, name: buyers.name },
        salesperson: { id: users.id, name: users.name },
      })
      .from(sales)
      .innerJoin(
        stockEntries,
        and(eq(stockEntries.storeId, sales.storeId), eq(stockEntries.id, sales.stockEntryId)),
      )
      .innerJoin(
        vehicles,
        and(eq(vehicles.storeId, stockEntries.storeId), eq(vehicles.id, stockEntries.vehicleId)),
      )
      .innerJoin(buyers, and(eq(buyers.storeId, sales.storeId), eq(buyers.id, sales.buyerPartyId)))
      .innerJoin(users, eq(users.id, sales.salespersonUserId))
      .leftJoin(
        reservedParties,
        and(
          eq(reservedParties.storeId, stockEntries.storeId),
          eq(reservedParties.id, stockEntries.reservedPartyId),
        ),
      )
      .where(where);
  }

  /** Monta as respostas com os pagamentos de cada venda (uma consulta para todos). */
  private async toResponses(
    tx: Tx,
    auth: AuthContext,
    rows: Awaited<ReturnType<SalesService['selectSales']>>,
  ): Promise<SaleResponse[]> {
    const ids = rows.map((r) => r.sale.id);
    const payments = ids.length
      ? await tx
          .select()
          .from(salePayments)
          .where(and(eq(salePayments.storeId, auth.storeId), inArray(salePayments.saleId, ids)))
          .orderBy(asc(salePayments.createdAt), asc(salePayments.id))
      : [];

    return rows.map(({ sale: s, entry, reservedParty, totalCost, vehicle, buyer, salesperson }) => {
      const own = payments
        .filter((p) => p.saleId === s.id)
        .map((p) => ({
          id: p.id,
          method: p.method,
          amount: moneyFromDecimal(p.amount),
          notes: p.notes,
        }));
      return {
        id: s.id,
        status: s.status,
        stockEntry: {
          id: entry.id,
          status: entry.status,
          totalCost: moneyFromDecimal(totalCost),
          reservedParty,
        },
        vehicle,
        buyer,
        salesperson,
        soldOn: s.soldOn,
        price: moneyFromDecimal(s.price),
        payments: own,
        paymentsTotal: own.reduce((sum, p) => sum + p.amount, 0),
        externalInvoiceKey: s.externalInvoiceKey,
        confirmedAt: s.confirmedAt?.toISOString() ?? null,
        cancelledAt: s.cancelledAt?.toISOString() ?? null,
        cancelReason: s.cancelReason,
        notes: s.notes,
        createdAt: s.createdAt.toISOString(),
        updatedAt: s.updatedAt.toISOString(),
      };
    });
  }

  private async loadOne(tx: Tx, auth: AuthContext, id: string): Promise<SaleResponse> {
    const rows = await this.selectSales(
      tx,
      and(eq(sales.storeId, auth.storeId), eq(sales.id, id)),
    ).limit(1);
    if (!rows.length) throw new NotFoundException(NOT_FOUND);
    return (await this.toResponses(tx, auth, rows))[0]!;
  }

  /** Lista da loja, mais recentes primeiro. Padrão: em aberto (rascunho ou confirmada). */
  list(auth: AuthContext, filter: SaleFilter, q: string, page: number): Promise<SaleListResponse> {
    return withTenant(this.db, auth, async (tx) => {
      const statusFilter =
        filter === 'all'
          ? undefined
          : filter === 'open'
            ? ne(sales.status, 'cancelled')
            : eq(sales.status, filter);
      const term = q.trim();
      const search = term
        ? or(vehicleSearchFilter(term), ilike(buyers.name, `%${likeLiteral(term)}%`))
        : undefined;
      const where = and(eq(sales.storeId, auth.storeId), statusFilter, search);

      const [rows, [count]] = await Promise.all([
        this.selectSales(tx, where)
          .orderBy(desc(sales.soldOn), desc(sales.createdAt), desc(sales.id))
          .limit(SALES_PAGE_SIZE)
          .offset((page - 1) * SALES_PAGE_SIZE),
        tx
          .select({ n: sql<number>`count(*)::int` })
          .from(sales)
          .innerJoin(
            stockEntries,
            and(eq(stockEntries.storeId, sales.storeId), eq(stockEntries.id, sales.stockEntryId)),
          )
          .innerJoin(
            vehicles,
            and(
              eq(vehicles.storeId, stockEntries.storeId),
              eq(vehicles.id, stockEntries.vehicleId),
            ),
          )
          .innerJoin(
            buyers,
            and(eq(buyers.storeId, sales.storeId), eq(buyers.id, sales.buyerPartyId)),
          )
          .where(where),
      ]);

      return {
        items: await this.toResponses(tx, auth, rows),
        total: count!.n,
        page,
        pageSize: SALES_PAGE_SIZE,
      };
    });
  }

  get(auth: AuthContext, id: string): Promise<SaleResponse> {
    if (!isUuid(id)) throw new NotFoundException(NOT_FOUND);
    return withTenant(this.db, auth, (tx) => this.loadOne(tx, auth, id));
  }

  /** Comprador e vendedor da loja, data que não está no futuro. Devolve quem vendeu. */
  private async checkSaleFields(
    tx: Tx,
    auth: AuthContext,
    input: SaleUpdateInput,
  ): Promise<string> {
    if (input.soldOn > (await todayInBrazil(tx))) {
      invalid('soldOn', 'A data da venda não pode ser no futuro');
    }
    const [buyer] = await tx
      .select({ id: parties.id })
      .from(parties)
      .where(and(eq(parties.storeId, auth.storeId), eq(parties.id, input.buyerPartyId)))
      .limit(1);
    if (!buyer) invalid('buyerPartyId', 'Comprador não encontrado');

    const salespersonId = input.salespersonUserId ?? auth.userId;
    const [member] = await tx
      .select({ userId: memberships.userId })
      .from(memberships)
      .where(and(eq(memberships.storeId, auth.storeId), eq(memberships.userId, salespersonId)))
      .limit(1);
    if (!member) invalid('salespersonUserId', 'Vendedor não encontrado nesta loja');
    return salespersonId;
  }

  private async insertPayments(
    tx: Tx,
    auth: AuthContext,
    saleId: string,
    payments: SaleUpdateInput['payments'],
  ) {
    if (!payments.length) return;
    await tx.insert(salePayments).values(
      payments.map((p) => ({
        storeId: auth.storeId,
        saleId,
        method: p.method,
        amount: moneyToDecimal(p.amount),
        notes: p.notes,
        createdBy: auth.userId,
      })),
    );
  }

  /** Rascunho de venda. Não muda o estoque. */
  async create(auth: AuthContext, input: SaleCreateInput): Promise<SaleResponse> {
    try {
      return await withTenant(this.db, auth, async (tx) => {
        const [entry] = await tx
          .select({ status: stockEntries.status })
          .from(stockEntries)
          .where(
            and(eq(stockEntries.storeId, auth.storeId), eq(stockEntries.id, input.stockEntryId)),
          )
          .limit(1);
        if (!entry) invalid('stockEntryId', 'Veículo não encontrado no estoque');
        if (entry.status === 'sold') throw new ConflictException('Este veículo já foi vendido');

        const salespersonUserId = await this.checkSaleFields(tx, auth, input);
        const [sale] = await tx
          .insert(sales)
          .values({
            storeId: auth.storeId,
            stockEntryId: input.stockEntryId,
            buyerPartyId: input.buyerPartyId,
            salespersonUserId,
            status: 'draft',
            soldOn: input.soldOn,
            price: moneyToDecimal(input.price),
            notes: input.notes,
            createdBy: auth.userId,
          })
          .returning({ id: sales.id });
        await this.insertPayments(tx, auth, sale!.id, input.payments);
        return this.loadOne(tx, auth, sale!.id);
      });
    } catch (error) {
      if (isUniqueViolation(error, 'sales_open_stock_entry_uq')) {
        throw new ConflictException(OPEN_SALE_EXISTS);
      }
      throw error;
    }
  }

  /** Trava a venda (FOR UPDATE) para que confirmar, editar e cancelar não se cruzem. */
  private async lockSale(tx: Tx, auth: AuthContext, id: string) {
    const [sale] = await tx
      .select()
      .from(sales)
      .where(and(eq(sales.storeId, auth.storeId), eq(sales.id, id)))
      .for('update')
      .limit(1);
    if (!sale) throw new NotFoundException(NOT_FOUND);
    return sale;
  }

  private lockEntry(tx: Tx, auth: AuthContext, entryId: string) {
    return tx
      .select()
      .from(stockEntries)
      .where(and(eq(stockEntries.storeId, auth.storeId), eq(stockEntries.id, entryId)))
      .for('update')
      .limit(1)
      .then((rows) => rows[0]!);
  }

  /** Edita o rascunho: dados e pagamentos (os pagamentos são substituídos). */
  update(auth: AuthContext, id: string, input: SaleUpdateInput): Promise<SaleResponse> {
    if (!isUuid(id)) throw new NotFoundException(NOT_FOUND);
    return withTenant(this.db, auth, async (tx) => {
      const sale = await this.lockSale(tx, auth, id);
      if (sale.status !== 'draft') {
        throw new ConflictException('Só é possível editar uma venda em rascunho');
      }
      const salespersonUserId = await this.checkSaleFields(tx, auth, input);
      await tx
        .update(sales)
        .set({
          buyerPartyId: input.buyerPartyId,
          salespersonUserId,
          soldOn: input.soldOn,
          price: moneyToDecimal(input.price),
          notes: input.notes,
        })
        .where(and(eq(sales.storeId, auth.storeId), eq(sales.id, id)));
      await tx
        .delete(salePayments)
        .where(and(eq(salePayments.storeId, auth.storeId), eq(salePayments.saleId, id)));
      await this.insertPayments(tx, auth, id, input.payments);
      return this.loadOne(tx, auth, id);
    });
  }

  /**
   * Confirma a venda numa transação: confere comprador e pagamentos, marca a entrada como
   * vendida (limpando a reserva) e registra no histórico.
   */
  confirm(auth: AuthContext, id: string): Promise<SaleResponse> {
    if (!isUuid(id)) throw new NotFoundException(NOT_FOUND);
    return withTenant(this.db, auth, async (tx) => {
      const sale = await this.lockSale(tx, auth, id);
      if (sale.status !== 'draft') {
        throw new ConflictException(
          sale.status === 'confirmed' ? 'Esta venda já foi confirmada' : 'Esta venda foi cancelada',
        );
      }
      const entry = await this.lockEntry(tx, auth, sale.stockEntryId);
      if (entry.status === 'sold') throw new ConflictException('Este veículo já foi vendido');

      const [buyer] = await tx
        .select({ document: parties.document })
        .from(parties)
        .where(and(eq(parties.storeId, auth.storeId), eq(parties.id, sale.buyerPartyId)))
        .limit(1);
      if (!buyer?.document) {
        invalid('buyerPartyId', 'Complete o CPF/CNPJ do comprador antes de confirmar a venda');
      }

      const payments = await tx
        .select({ amount: salePayments.amount })
        .from(salePayments)
        .where(and(eq(salePayments.storeId, auth.storeId), eq(salePayments.saleId, id)));
      const price = moneyFromDecimal(sale.price);
      const paid = payments.reduce((sum, p) => sum + moneyFromDecimal(p.amount), 0);
      if (!payments.length) invalid('payments', 'Informe como a venda foi paga');
      if (paid !== price) {
        invalid(
          'payments',
          `A soma dos pagamentos (${formatBrl(paid)}) precisa ser igual ao preço (${formatBrl(price)})`,
        );
      }

      await tx
        .update(stockEntries)
        .set({ status: 'sold', reservedPartyId: null, reservedUntil: null })
        .where(and(eq(stockEntries.storeId, auth.storeId), eq(stockEntries.id, entry.id)));
      await tx.insert(statusEvents).values({
        storeId: auth.storeId,
        stockEntryId: entry.id,
        fromStatus: entry.status,
        toStatus: 'sold',
        note: 'Venda confirmada',
        createdBy: auth.userId,
      });
      await tx
        .update(sales)
        .set({ status: 'confirmed', confirmedAt: sql`now()` })
        .where(and(eq(sales.storeId, auth.storeId), eq(sales.id, id)));
      return this.loadOne(tx, auth, id);
    });
  }

  /**
   * Cancela. Rascunho: qualquer um descarta. Confirmada: só o dono; o veículo volta a ficar
   * disponível. Venda confirmada com troca não pode ser cancelada no marco 1.
   */
  cancel(auth: AuthContext, id: string, input: SaleCancelInput): Promise<SaleResponse> {
    if (!isUuid(id)) throw new NotFoundException(NOT_FOUND);
    return withTenant(this.db, auth, async (tx) => {
      const sale = await this.lockSale(tx, auth, id);
      if (sale.status === 'cancelled') throw new ConflictException('Esta venda já foi cancelada');

      if (sale.status === 'confirmed') {
        requireOwner(auth, 'cancelar uma venda confirmada');
        const [tradeIn] = await tx
          .select({ id: salePayments.id })
          .from(salePayments)
          .where(
            and(
              eq(salePayments.storeId, auth.storeId),
              eq(salePayments.saleId, id),
              eq(salePayments.method, 'trade_in'),
            ),
          )
          .limit(1);
        if (tradeIn) {
          throw new ConflictException(
            'Venda com veículo na troca não pode ser cancelada por aqui; fale com o contador',
          );
        }
        const entry = await this.lockEntry(tx, auth, sale.stockEntryId);
        if (entry.status === 'sold') {
          await tx
            .update(stockEntries)
            .set({ status: 'available' })
            .where(and(eq(stockEntries.storeId, auth.storeId), eq(stockEntries.id, entry.id)));
          await tx.insert(statusEvents).values({
            storeId: auth.storeId,
            stockEntryId: entry.id,
            fromStatus: 'sold',
            toStatus: 'available',
            note: `Venda cancelada: ${input.reason}`,
            createdBy: auth.userId,
          });
        }
      }

      await tx
        .update(sales)
        .set({ status: 'cancelled', cancelledAt: sql`now()`, cancelReason: input.reason })
        .where(and(eq(sales.storeId, auth.storeId), eq(sales.id, id)));
      return this.loadOne(tx, auth, id);
    });
  }

  /** Chave da nota emitida fora do sistema; só em venda confirmada. */
  setInvoice(auth: AuthContext, id: string, input: SaleInvoiceInput): Promise<SaleResponse> {
    if (!isUuid(id)) throw new NotFoundException(NOT_FOUND);
    return withTenant(this.db, auth, async (tx) => {
      const sale = await this.lockSale(tx, auth, id);
      if (sale.status !== 'confirmed') {
        throw new ConflictException('A nota só pode ser informada numa venda confirmada');
      }
      await tx
        .update(sales)
        .set({ externalInvoiceKey: input.externalInvoiceKey })
        .where(and(eq(sales.storeId, auth.storeId), eq(sales.id, id)));
      return this.loadOne(tx, auth, id);
    });
  }
}
