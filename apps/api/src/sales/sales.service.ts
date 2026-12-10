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
  sellerFiscalType,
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
import { and, asc, desc, eq, ilike, inArray, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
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
  invoiceIssuances,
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
import { rethrowVehicleDuplicate, vehicleSearchFilter } from '../vehicles/vehicles.service.js';

const NOT_FOUND = 'Venda não encontrada';
const OPEN_SALE_EXISTS = 'Já existe uma venda em aberto para este veículo';

const buyers = alias(parties, 'buyer');
const reservedParties = alias(parties, 'reserved_party');
const tradeInVehicles = alias(vehicles, 'trade_in_vehicle');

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
          category: vehicles.category,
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
          .select({
            payment: salePayments,
            vehicle: {
              id: tradeInVehicles.id,
              brand: tradeInVehicles.brand,
              model: tradeInVehicles.model,
              version: tradeInVehicles.version,
              plate: tradeInVehicles.plate,
              manufactureYear: tradeInVehicles.manufactureYear,
              modelYear: tradeInVehicles.modelYear,
            },
            tradeInEntryId: acquisitions.stockEntryId,
          })
          .from(salePayments)
          .leftJoin(
            tradeInVehicles,
            and(
              eq(tradeInVehicles.storeId, salePayments.storeId),
              eq(tradeInVehicles.id, salePayments.tradeInVehicleId),
            ),
          )
          .leftJoin(
            acquisitions,
            and(
              eq(acquisitions.storeId, salePayments.storeId),
              eq(acquisitions.id, salePayments.tradeInAcquisitionId),
            ),
          )
          .where(and(eq(salePayments.storeId, auth.storeId), inArray(salePayments.saleId, ids)))
          .orderBy(asc(salePayments.createdAt), asc(salePayments.id))
      : [];

    return rows.map(({ sale: s, entry, reservedParty, totalCost, vehicle, buyer, salesperson }) => {
      const own = payments
        .filter(({ payment: p }) => p.saleId === s.id)
        .map(({ payment: p, vehicle, tradeInEntryId }) => ({
          id: p.id,
          method: p.method,
          amount: moneyFromDecimal(p.amount),
          tradeIn:
            vehicle && p.tradeInKm !== null
              ? { vehicle, km: p.tradeInKm, stockEntryId: tradeInEntryId }
              : null,
          notes: p.notes,
        }));
      return {
        id: s.id,
        status: s.status,
        stockEntry: {
          id: entry.id,
          status: entry.status,
          // O vendedor vê só o valor do veículo: custo total fica com o dono.
          totalCost: auth.role === 'owner' ? moneyFromDecimal(totalCost) : null,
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
      .where(
        and(
          eq(memberships.storeId, auth.storeId),
          eq(memberships.userId, salespersonId),
          isNull(memberships.deactivatedAt),
        ),
      )
      .limit(1);
    if (!member) invalid('salespersonUserId', 'Vendedor não encontrado nesta loja');
    return salespersonId;
  }

  /**
   * Grava os pagamentos. Troca: veículo novo é cadastrado agora; já cadastrado precisa ser
   * da loja, não pode ser o veículo vendido nem estar no estoque.
   */
  private async insertPayments(
    tx: Tx,
    auth: AuthContext,
    saleId: string,
    soldVehicleId: string,
    payments: SaleUpdateInput['payments'],
  ) {
    const seen = new Set<string>();
    for (const p of payments) {
      let tradeInVehicleId: string | null = null;
      if (p.tradeIn) {
        if (p.tradeIn.vehicle) {
          const [created] = await tx
            .insert(vehicles)
            .values({ ...p.tradeIn.vehicle, storeId: auth.storeId, createdBy: auth.userId })
            .returning({ id: vehicles.id });
          tradeInVehicleId = created!.id;
        } else {
          tradeInVehicleId = p.tradeIn.vehicleId!;
          const [existing] = await tx
            .select({ id: vehicles.id })
            .from(vehicles)
            .where(and(eq(vehicles.storeId, auth.storeId), eq(vehicles.id, tradeInVehicleId)))
            .limit(1);
          if (!existing) invalid('payments', 'Veículo da troca não encontrado');
          if (tradeInVehicleId === soldVehicleId) {
            invalid('payments', 'O veículo da troca não pode ser o próprio veículo vendido');
          }
          const [open] = await tx
            .select({ id: stockEntries.id })
            .from(stockEntries)
            .where(
              and(
                eq(stockEntries.storeId, auth.storeId),
                eq(stockEntries.vehicleId, tradeInVehicleId),
                ne(stockEntries.status, 'sold'),
              ),
            )
            .limit(1);
          if (open) invalid('payments', 'O veículo da troca já está no estoque da loja');
        }
        if (seen.has(tradeInVehicleId)) {
          invalid('payments', 'O mesmo veículo aparece duas vezes na troca');
        }
        seen.add(tradeInVehicleId);
      }
      await tx.insert(salePayments).values({
        storeId: auth.storeId,
        saleId,
        method: p.method,
        amount: moneyToDecimal(p.amount),
        tradeInVehicleId,
        tradeInKm: p.tradeIn?.km ?? null,
        notes: p.notes,
        createdBy: auth.userId,
      });
    }
  }

  /** Veículo da entrada que está sendo vendida. */
  private async vehicleOfEntry(tx: Tx, auth: AuthContext, entryId: string): Promise<string> {
    const [row] = await tx
      .select({ vehicleId: stockEntries.vehicleId })
      .from(stockEntries)
      .where(and(eq(stockEntries.storeId, auth.storeId), eq(stockEntries.id, entryId)))
      .limit(1);
    return row!.vehicleId;
  }

  /** Rascunho de venda. Não muda o estoque. */
  async create(auth: AuthContext, input: SaleCreateInput): Promise<SaleResponse> {
    try {
      return await withTenant(this.db, auth, async (tx) => {
        const [entry] = await tx
          .select({ status: stockEntries.status, vehicleId: stockEntries.vehicleId })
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
        await this.insertPayments(tx, auth, sale!.id, entry.vehicleId, input.payments);
        return this.loadOne(tx, auth, sale!.id);
      });
    } catch (error) {
      if (isUniqueViolation(error, 'sales_open_stock_entry_uq')) {
        throw new ConflictException(OPEN_SALE_EXISTS);
      }
      rethrowVehicleDuplicate(error);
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
  async update(auth: AuthContext, id: string, input: SaleUpdateInput): Promise<SaleResponse> {
    if (!isUuid(id)) throw new NotFoundException(NOT_FOUND);
    try {
      return await withTenant(this.db, auth, async (tx) => {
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
        const soldVehicleId = await this.vehicleOfEntry(tx, auth, sale.stockEntryId);
        await this.insertPayments(tx, auth, id, soldVehicleId, input.payments);
        return this.loadOne(tx, auth, id);
      });
    } catch (error) {
      rethrowVehicleDuplicate(error);
    }
  }

  /**
   * Confirma a venda numa transação: confere comprador e pagamentos, marca a entrada como
   * vendida (limpando a reserva) e registra no histórico.
   */
  async confirm(auth: AuthContext, id: string): Promise<SaleResponse> {
    if (!isUuid(id)) throw new NotFoundException(NOT_FOUND);
    try {
      return await withTenant(this.db, auth, async (tx) => {
        const sale = await this.lockSale(tx, auth, id);
        if (sale.status !== 'draft') {
          throw new ConflictException(
            sale.status === 'confirmed'
              ? 'Esta venda já foi confirmada'
              : 'Esta venda foi cancelada',
          );
        }
        const entry = await this.lockEntry(tx, auth, sale.stockEntryId);
        if (entry.status === 'sold') throw new ConflictException('Este veículo já foi vendido');

        const [buyer] = await tx
          .select()
          .from(parties)
          .where(and(eq(parties.storeId, auth.storeId), eq(parties.id, sale.buyerPartyId)))
          .limit(1);
        if (!buyer?.document) {
          invalid('buyerPartyId', 'Complete o CPF/CNPJ do comprador antes de confirmar a venda');
        }

        const payments = await tx
          .select()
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

        const tradeIns = payments.filter((p) => p.method === 'trade_in');
        if (tradeIns.length) {
          // Na troca, o comprador é quem vende o veículo recebido: o tipo fiscal dele é copiado.
          const fiscal = sellerFiscalType(buyer);
          if (!fiscal.ok) {
            invalid(
              'buyerPartyId',
              'Informe o regime tributário do comprador (PJ): ele vende o veículo da troca',
            );
          }
          for (const p of tradeIns) {
            const [tradeEntry] = await tx
              .insert(stockEntries)
              .values({
                storeId: auth.storeId,
                vehicleId: p.tradeInVehicleId!,
                status: 'available',
                entryDate: sale.soldOn,
                entryKm: p.tradeInKm!,
                createdBy: auth.userId,
              })
              .returning({ id: stockEntries.id });
            const [acquisition] = await tx
              .insert(acquisitions)
              .values({
                storeId: auth.storeId,
                stockEntryId: tradeEntry!.id,
                kind: 'trade_in',
                sellerPartyId: buyer.id,
                sellerFiscalType: fiscal.type,
                acquiredOn: sale.soldOn,
                amount: p.amount,
                createdBy: auth.userId,
              })
              .returning({ id: acquisitions.id });
            await tx.insert(statusEvents).values({
              storeId: auth.storeId,
              stockEntryId: tradeEntry!.id,
              fromStatus: null,
              toStatus: 'available',
              note: 'Recebido na troca',
              createdBy: auth.userId,
            });
            await tx
              .update(salePayments)
              .set({ tradeInAcquisitionId: acquisition!.id })
              .where(and(eq(salePayments.storeId, auth.storeId), eq(salePayments.id, p.id)));
          }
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
    } catch (error) {
      // O veículo da troca entrou no estoque depois do rascunho.
      if (isUniqueViolation(error, 'stock_entries_open_vehicle_uq')) {
        throw new ConflictException('O veículo da troca já está no estoque da loja');
      }
      throw error;
    }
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
        if (await this.hasActiveIssuance(tx, auth, id)) {
          throw new ConflictException(
            'Esta venda tem nota emitida (ou em emissão) pelo NotaMotors. O cancelamento da nota ainda não está disponível; fale com o contador',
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
      // Uma venda, uma nota: com nota pelo NotaMotors, não cabe chave de nota de fora.
      if (await this.hasActiveIssuance(tx, auth, id)) {
        throw new ConflictException(
          'Esta venda já tem nota emitida (ou em emissão) pelo NotaMotors',
        );
      }
      await tx
        .update(sales)
        .set({ externalInvoiceKey: input.externalInvoiceKey })
        .where(and(eq(sales.storeId, auth.storeId), eq(sales.id, id)));
      return this.loadOne(tx, auth, id);
    });
  }

  /** Pedido de NF-e pelo NotaMotors em andamento ou autorizado (a venda já está travada). */
  private async hasActiveIssuance(tx: Tx, auth: AuthContext, saleId: string): Promise<boolean> {
    const [row] = await tx
      .select({ id: invoiceIssuances.id })
      .from(invoiceIssuances)
      .where(
        and(
          eq(invoiceIssuances.storeId, auth.storeId),
          eq(invoiceIssuances.saleId, saleId),
          inArray(invoiceIssuances.status, ['requested', 'processing', 'authorized']),
        ),
      )
      .limit(1);
    return row !== undefined;
  }
}
