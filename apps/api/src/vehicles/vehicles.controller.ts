import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  vehicleInputSchema,
  type VehicleInput,
  type VehicleListResponse,
  type VehicleResponse,
} from '@notamotors/shared';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth } from '../auth/current-auth.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { VehiclesService } from './vehicles.service.js';

/** Veículos (identidade física). Dono e vendedor podem cadastrar e editar. */
@Controller('vehicles')
export class VehiclesController {
  constructor(private readonly vehicles: VehiclesService) {}

  @Get()
  list(
    @CurrentAuth() auth: AuthContext,
    @Query('q') q?: string,
    @Query('page') page?: string,
  ): Promise<VehicleListResponse> {
    const n = Number.parseInt(page ?? '1', 10);
    return this.vehicles.list(auth, (q ?? '').slice(0, 100), Number.isFinite(n) && n > 0 ? n : 1);
  }

  @Get(':id')
  get(@CurrentAuth() auth: AuthContext, @Param('id') id: string): Promise<VehicleResponse> {
    return this.vehicles.get(auth, id);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(vehicleInputSchema)) body: VehicleInput,
  ): Promise<VehicleResponse> {
    return this.vehicles.create(auth, body);
  }

  @Put(':id')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(vehicleInputSchema)) body: VehicleInput,
  ): Promise<VehicleResponse> {
    return this.vehicles.update(auth, id, body);
  }
}
