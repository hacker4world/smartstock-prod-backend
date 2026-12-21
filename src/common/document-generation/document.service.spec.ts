import { ConfigService } from '@nestjs/config';
import { DocumentService } from './document.service';
import {
  Export,
  ExportType,
} from 'src/import-export-module/entities/export.entity';

describe('DocumentService shippingMethod', () => {
  let service: DocumentService;

  beforeEach(() => {
    service = new DocumentService({} as ConfigService);
  });

  it('uses sortie.shippingMethod in generateFicheExpeditionHtmlForSortie for to-construction-site', async () => {
    const sortie = {
      id: 1,
      date: new Date('2026-12-21'),
      exportType: ExportType.TO_CONSTRUCTION_SITE,
      shippingMethod: 'Transporteur privé',
      transporterName: 'Ali',
      transporterMatricule: '123 TUN 456',
      constructionSite: { name: 'Chantier Nord', address: 'Tunis' },
      exportItems: [],
    } as unknown as Export;

    const html = await service.generateFicheExpeditionHtmlForSortie(sortie);
    expect(html).toContain(
      "<strong>Méthode d'expédition:</strong> Transporteur privé",
    );
  });

  it('uses sortie.shippingMethod in generateFicheExpeditionHtmlForSortie for to-warehouse', async () => {
    const sortie = {
      id: 2,
      date: new Date('2026-12-21'),
      exportType: ExportType.TO_WAREHOUSE,
      shippingMethod: 'Camion société',
      transporterName: 'Sami',
      transporterMatricule: '999 TUN 111',
      fromWarehouse: { name: 'Dépôt A' },
      warehouse: { name: 'Dépôt B', address: 'Sfax' },
      exportItems: [],
    } as unknown as Export;

    const html = await service.generateFicheExpeditionHtmlForSortie(sortie);
    expect(html).toContain(
      "<strong>Méthode d'expédition:</strong> Camion société",
    );
  });

  it('uses sortie.shippingMethod in generateBLHtmlForSortie for external exports', async () => {
    const sortie = {
      id: 3,
      date: new Date('2026-12-21'),
      exportType: ExportType.EXTERNAL,
      shippingMethod: 'Livraison express',
      entrepriseName: 'ACME',
      clientName: 'Client X',
      withTransporter: false,
      exportItems: [],
    } as unknown as Export;

    const html = await service.generateBLHtmlForSortie(sortie);
    expect(html).toContain(
      "<strong>Méthode d'expédition:</strong> Livraison express",
    );
  });
});
