import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  VEHICLES_PAGE_SIZE,
  type VehicleInput,
  type VehicleListResponse,
  type VehicleResponse,
} from '@notamotors/shared';
import { and, desc, eq, ilike, or, sql, type SQL } from 'drizzle-orm';
import type { AuthContext } from '../auth/auth-context.js';
import { likeLiteral } from '../common/like.js';
import { isUuid } from '../common/uuid.js';
import type { Database } from '../db/client.js';
import { DATABASE } from '../db/database.module.js';
import { isUniqueViolation } from '../db/errors.js';
import { vehicles } from '../db/schema/index.js';
import { withTenant } from '../db/tenant.js';

type VehicleRow = typeof vehicles.$inferSelect;

const NOT_FOUND = 'Veículo não encontrado';
const DUPLICATES: Record<string, string> = {
  vehicles_store_chassis_uq: 'Já existe um veículo com este chassi nesta loja',
  vehicles_store_renavam_uq: 'Já existe um veículo com este RENAVAM nesta loja',
};

export function toVehicleResponse(row: VehicleRow): VehicleResponse {
  // storeId e createdBy não saem da API.
  return {
    id: row.id,
    category: row.category,
    chassis: row.chassis,
    renavam: row.renavam,
    plate: row.plate,
    brand: row.brand,
    model: row.model,
    version: row.version,
    manufactureYear: row.manufactureYear,
    modelYear: row.modelYear,
    color: row.color,
    fuel: row.fuel,
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Busca por marca, modelo ou versão (qualquer parte), início da placa ou do RENAVAM,
 * e qualquer parte do chassi (é comum digitar o final). Usada também pelo estoque.
 */
export function vehicleSearchFilter(q: string): SQL | undefined {
  const term = q.trim();
  if (!term) return undefined;
  const code = likeLiteral(term.replace(/[\s.-]/g, '').toUpperCase());
  const text = `%${likeLiteral(term)}%`;
  return or(
    ilike(vehicles.brand, text),
    ilike(vehicles.model, text),
    ilike(vehicles.version, text),
    sql`(${vehicles.brand} || ' ' || ${vehicles.model}) ilike ${text}`,
    code ? ilike(vehicles.plate, `${code}%`) : undefined,
    code ? ilike(vehicles.renavam, `${code}%`) : undefined,
    code ? ilike(vehicles.chassis, `%${code}%`) : undefined,
  );
}

/** Chassi ou RENAVAM repetido na loja → 409 com o campo certo na mensagem. */
export function rethrowVehicleDuplicate(error: unknown): never {
  for (const [constraint, message] of Object.entries(DUPLICATES)) {
    if (isUniqueViolation(error, constraint)) throw new ConflictException(message);
  }
  throw error;
}

@Injectable()
export class VehiclesService {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** Lista da loja, mais recentes primeiro, com a busca de `vehicleSearchFilter`. */
  list(auth: AuthContext, q: string, page: number): Promise<VehicleListResponse> {
    return withTenant(this.db, auth, async (tx) => {
      const filter = vehicleSearchFilter(q);
      const where = and(eq(vehicles.storeId, auth.storeId), filter);

      const [rows, [count]] = await Promise.all([
        tx
          .select()
          .from(vehicles)
          .where(where)
          .orderBy(desc(vehicles.createdAt), desc(vehicles.id))
          .limit(VEHICLES_PAGE_SIZE)
          .offset((page - 1) * VEHICLES_PAGE_SIZE),
        tx
          .select({ n: sql<number>`count(*)::int` })
          .from(vehicles)
          .where(where),
      ]);

      return {
        items: rows.map(toVehicleResponse),
        total: count!.n,
        page,
        pageSize: VEHICLES_PAGE_SIZE,
      };
    });
  }

  get(auth: AuthContext, id: string): Promise<VehicleResponse> {
    if (!isUuid(id)) throw new NotFoundException(NOT_FOUND);
    return withTenant(this.db, auth, async (tx) => {
      const [row] = await tx
        .select()
        .from(vehicles)
        .where(and(eq(vehicles.storeId, auth.storeId), eq(vehicles.id, id)))
        .limit(1);
      if (!row) throw new NotFoundException(NOT_FOUND);
      return toVehicleResponse(row);
    });
  }

  async create(auth: AuthContext, input: VehicleInput): Promise<VehicleResponse> {
    try {
      return await withTenant(this.db, auth, async (tx) => {
        const [row] = await tx
          .insert(vehicles)
          .values({ ...input, storeId: auth.storeId, createdBy: auth.userId })
          .returning();
        return toVehicleResponse(row!);
      });
    } catch (error) {
      rethrowVehicleDuplicate(error);
    }
  }

  async update(auth: AuthContext, id: string, input: VehicleInput): Promise<VehicleResponse> {
    if (!isUuid(id)) throw new NotFoundException(NOT_FOUND);
    try {
      return await withTenant(this.db, auth, async (tx) => {
        const [row] = await tx
          .update(vehicles)
          .set(input)
          .where(and(eq(vehicles.storeId, auth.storeId), eq(vehicles.id, id)))
          .returning();
        if (!row) throw new NotFoundException(NOT_FOUND);
        return toVehicleResponse(row);
      });
    } catch (error) {
      rethrowVehicleDuplicate(error);
    }
  }
}
