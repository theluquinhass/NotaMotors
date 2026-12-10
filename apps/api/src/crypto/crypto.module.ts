import { Global, Module } from '@nestjs/common';
import { lazySecretBox, SECRET_BOX } from './secret-box.js';

@Global()
@Module({
  providers: [{ provide: SECRET_BOX, useFactory: lazySecretBox }],
  exports: [SECRET_BOX],
})
export class CryptoModule {}
