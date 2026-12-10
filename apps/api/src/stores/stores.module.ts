import { Module } from '@nestjs/common';
import { CERTIFICATE_SECRET_BOX, lazyCertificateSecretBox } from '../crypto/secret-box.js';
import { StoreCertificateService } from './store-certificate.service.js';
import { StoreFiscalService } from './store-fiscal.service.js';
import { StoresController } from './stores.controller.js';

@Module({
  controllers: [StoresController],
  providers: [
    StoreFiscalService,
    StoreCertificateService,
    { provide: CERTIFICATE_SECRET_BOX, useFactory: lazyCertificateSecretBox },
  ],
})
export class StoresModule {}
