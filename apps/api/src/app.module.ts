import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module.js';
import { DatabaseModule } from './db/database.module.js';
import { HealthController } from './health/health.controller.js';
import { PartiesModule } from './parties/parties.module.js';
import { StoresModule } from './stores/stores.module.js';
import { VehiclesModule } from './vehicles/vehicles.module.js';

@Module({
  imports: [DatabaseModule, AuthModule, StoresModule, PartiesModule, VehiclesModule],
  controllers: [HealthController],
})
export class AppModule {}
