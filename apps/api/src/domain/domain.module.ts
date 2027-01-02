import { Module } from '@nestjs/common';

import { AlertsModule } from './alerts/alerts.module';
import { AskModule } from './ask/ask.module';
import { CaptureModule } from './capture/capture.module';
import { CatalogModule } from './catalog/catalog.module';
import { EvidenceModule } from './evidence/evidence.module';
import { PictureSourceModule } from './picture-source';
import { TextMatchModule } from './text-match';
import { PlacesModule } from './places/places.module';
import { SearchModule } from './search/search.module';
import { StockModule } from './stock/stock.module';

/**
 * Inventra's own domain, one folder per context. What each owns, and which may
 * use which, is in docs/ARCHITECTURE.md; `dependencies.ts` is the same rule as
 * data and `test/domain-dependencies.spec.ts` enforces it.
 *
 * To fill a context in, copy the shape of `places/` (docs/PLATFORM.md, "Add a feature").
 */
@Module({
  imports: [PictureSourceModule, TextMatchModule, PlacesModule, CatalogModule, StockModule, EvidenceModule, CaptureModule, SearchModule, AskModule, AlertsModule],
})
export class DomainModule {}
