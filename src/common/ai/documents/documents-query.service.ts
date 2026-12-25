import { BadRequestException, Injectable } from '@nestjs/common';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { DataSource } from 'typeorm';
import { Import } from '../../../import-export-module/entities/import.entity';
import {
  Export,
  ExportType,
} from '../../../import-export-module/entities/export.entity';
import { ProductRequest } from '../../../request-return-module/entities/request.entity';
import { Return } from '../../../request-return-module/entities/return.entity';
import { PurchaseRequest } from '../../../purchase-request-module/entities/purchase-request.entity';
import { AgentToolError } from '../tools/ai-tool.types';
import type {
  BusinessDocumentType,
  DocumentEntityType,
  StoredDocumentType,
} from '../queries/query.types';
import { htmlToText } from './html-text.util';
import { extractPdfText } from './pdf-text.util';

export interface DocumentEntry {
  entity: DocumentEntityType;
  recordId: number;
  type: StoredDocumentType;
  field: BusinessDocumentType | null;
  filename: string;
  relativePath: string;
  url: string;
  exists: boolean;
  size: number | null;
  modifiedAt: string | null;
  extension: string;
  readable: boolean;
  format: 'html' | 'pdf' | 'text' | null;
  note?: string;
}

export interface ListDocumentsInput {
  entity: DocumentEntityType;
  recordId: number;
  documentType?: BusinessDocumentType;
}

export interface ReadDocumentInput {
  entity: DocumentEntityType;
  recordId: number;
  documentType?: BusinessDocumentType;
  filename?: string;
  offset: number;
  maxChars: number;
}

interface PrimaryDocumentField {
  field: BusinessDocumentType;
  filename: string | null;
  type: StoredDocumentType;
}

interface ResolvedRecordDocuments {
  dir: string;
  scanDir: boolean;
  fields: PrimaryDocumentField[];
}

const TEXT_EXTENSIONS = new Set([
  '.txt',
  '.md',
  '.csv',
  '.json',
  '.xml',
  '.log',
  '.text',
]);

const ENTITY_LABELS: Record<DocumentEntityType, string> = {
  imports: 'Import',
  exports: 'Export',
  product_requests: 'Product request',
  returns: 'Return',
  purchase_requests: 'Purchase request',
};

function isSafeFilename(filename: string): boolean {
  const trimmed = filename.trim();
  if (!trimmed || trimmed === '.' || trimmed === '..') return false;
  if (/[\\/\0]/.test(trimmed)) return false;
  return true;
}

function inferScannedDocumentType(filename: string): StoredDocumentType {
  const lower = filename.toLowerCase();
  if (/bon[_ -]?de[_ -]?commande/.test(lower)) return 'bonDeCommande';
  if (/(bande|bon)[_ -]?(de[_ -]?)?livraison/.test(lower)) {
    return 'bonDeLivraison';
  }
  if (/fiche[_ -]?expedition/.test(lower)) return 'ficheExpedition';
  if (/bon[_ -]?de[_ -]?retour/.test(lower)) return 'bonRetour';
  if (/demande[_ -]?achat/.test(lower)) return 'demandeAchat';
  return 'attachment';
}

function matchesDocumentType(
  entry: DocumentEntry,
  documentType: BusinessDocumentType,
): boolean {
  return entry.type === documentType || entry.field === documentType;
}

/**
 * Read-only access to documents attached to or generated for business
 * records (imports, exports, product requests, returns and purchase
 * requests). Files live under the backend uploads directory and are never
 * served outside of a record's own attachment set. Account and agent
 * document stores are intentionally not reachable.
 */
@Injectable()
export class DocumentsQueryService {
  constructor(private readonly dataSource: DataSource) {}

  private uploadsRoot(): string {
    return path.resolve(process.cwd(), 'uploads');
  }

  private async resolveRecordDocs(
    entity: DocumentEntityType,
    recordId: number,
  ): Promise<ResolvedRecordDocuments> {
    const root = this.uploadsRoot();

    switch (entity) {
      case 'imports': {
        const record = await this.dataSource.getRepository(Import).findOne({
          where: { id: recordId },
          loadEagerRelations: false,
        });
        if (!record) {
          throw new AgentToolError(
            'NOT_FOUND',
            `Import with id ${recordId} was not found.`,
            'Use list_records with entity "imports" to find valid import ids.',
          );
        }
        return {
          dir: root,
          scanDir: false,
          fields: [
            {
              field: 'bonDeCommande',
              filename: record.bonDeCommande?.trim() || null,
              type: 'bonDeCommande',
            },
            {
              field: 'bonDeLivraison',
              filename: record.bonDeLivraison?.trim() || null,
              type: 'bonDeLivraison',
            },
          ],
        };
      }
      case 'exports': {
        const record = await this.dataSource.getRepository(Export).findOne({
          where: { id: recordId },
          loadEagerRelations: false,
        });
        if (!record) {
          throw new AgentToolError(
            'NOT_FOUND',
            `Export with id ${recordId} was not found.`,
            'Use list_records with entity "exports" to find valid export ids.',
          );
        }
        return {
          dir: path.join(root, 'sorties', String(recordId)),
          scanDir: true,
          fields: [
            {
              field: 'ficheExpedition',
              filename: record.ficheExpedition?.trim() || null,
              type:
                record.exportType === ExportType.EXTERNAL
                  ? 'bonDeLivraison'
                  : 'ficheExpedition',
            },
          ],
        };
      }
      case 'product_requests': {
        const record = await this.dataSource
          .getRepository(ProductRequest)
          .findOne({
            where: { id: recordId },
            loadEagerRelations: false,
          });
        if (!record) {
          throw new AgentToolError(
            'NOT_FOUND',
            `Product request with id ${recordId} was not found.`,
            'Use list_records with entity "product_requests" to find valid request ids.',
          );
        }
        return {
          dir: path.join(root, 'demandes', String(recordId)),
          scanDir: true,
          fields: [
            {
              field: 'ficheExpedition',
              filename: record.ficheExpedition?.trim() || null,
              type: 'ficheExpedition',
            },
          ],
        };
      }
      case 'returns': {
        const record = await this.dataSource.getRepository(Return).findOne({
          where: { id: recordId },
          loadEagerRelations: false,
        });
        if (!record) {
          throw new AgentToolError(
            'NOT_FOUND',
            `Return with id ${recordId} was not found.`,
            'Use list_records with entity "returns" to find valid return ids.',
          );
        }
        return {
          dir: path.join(root, 'retours', String(recordId)),
          scanDir: true,
          fields: [
            {
              field: 'bonRetour',
              filename: record.bonRetour?.trim() || null,
              type: 'bonRetour',
            },
          ],
        };
      }
      case 'purchase_requests': {
        const record = await this.dataSource
          .getRepository(PurchaseRequest)
          .findOne({
            where: { id: recordId },
            loadEagerRelations: false,
          });
        if (!record) {
          throw new AgentToolError(
            'NOT_FOUND',
            `Purchase request with id ${recordId} was not found.`,
            'Use list_records with entity "purchase_requests" to find valid request ids.',
          );
        }
        return {
          dir: path.join(root, 'achats', String(recordId)),
          scanDir: true,
          fields: [
            {
              field: 'demandeAchat',
              filename: record.demandeAchat?.trim() || null,
              type: 'demandeAchat',
            },
          ],
        };
      }
    }
  }

  private formatForExtension(extension: string): {
    format: DocumentEntry['format'];
    readable: boolean;
  } {
    if (extension === '.html' || extension === '.htm') {
      return { format: 'html', readable: true };
    }
    if (extension === '.pdf') {
      return { format: 'pdf', readable: true };
    }
    if (TEXT_EXTENSIONS.has(extension)) {
      return { format: 'text', readable: true };
    }
    return { format: null, readable: false };
  }

  private async statRegularFile(
    baseDir: string,
    filename: string,
  ): Promise<{ size: number; modifiedAt: string } | null> {
    if (!isSafeFilename(filename)) return null;
    const base = path.resolve(baseDir);
    const target = path.resolve(base, filename);
    if (
      target === base ||
      !target.startsWith(base + path.sep)
    ) {
      return null;
    }
    try {
      const lstat = await fs.lstat(target);
      // Never follow symlinks: only regular files inside the target folder.
      if (!lstat.isFile() || lstat.isSymbolicLink()) return null;
      return {
        size: lstat.size,
        modifiedAt: lstat.mtime.toISOString(),
      };
    } catch {
      return null;
    }
  }

  private async listDirFiles(dir: string): Promise<string[]> {
    const absolute = path.resolve(dir);
    const root = this.uploadsRoot();
    if (
      absolute !== root &&
      !absolute.startsWith(root + path.sep)
    ) {
      return [];
    }
    try {
      const dirLstat = await fs.lstat(absolute);
      if (!dirLstat.isDirectory() || dirLstat.isSymbolicLink()) return [];
      const entries = await fs.readdir(absolute, { withFileTypes: true });
      return entries
        .filter((entry) => entry.isFile() && !entry.isSymbolicLink())
        .map((entry) => entry.name);
    } catch {
      return [];
    }
  }

  private buildEntry(
    entity: DocumentEntityType,
    recordId: number,
    baseDir: string,
    filename: string,
    type: StoredDocumentType,
    field: BusinessDocumentType | null,
    stat: { size: number; modifiedAt: string } | null,
  ): DocumentEntry {
    const root = this.uploadsRoot();
    const absolute = path.resolve(baseDir, filename);
    const relativePath = path
      .relative(root, absolute)
      .split(path.sep)
      .join('/');
    const extension = path.extname(filename).toLowerCase();
    const { format, readable } = this.formatForExtension(extension);
    const exists = stat !== null;

    return {
      entity,
      recordId,
      type,
      field,
      filename,
      relativePath,
      url: `/uploads/${relativePath
        .split('/')
        .map((segment) => encodeURIComponent(segment))
        .join('/')}`,
      exists,
      size: stat?.size ?? null,
      modifiedAt: stat?.modifiedAt ?? null,
      extension,
      readable: exists && readable,
      format,
      ...(!exists
        ? { note: 'Referenced file was not found in the uploads folder.' }
        : !readable
          ? { note: `Text extraction is not supported for ${extension || 'this'} files.` }
          : {}),
    };
  }

  private async collectEntries(
    entity: DocumentEntityType,
    recordId: number,
  ): Promise<DocumentEntry[]> {
    const resolved = await this.resolveRecordDocs(entity, recordId);
    const entries: DocumentEntry[] = [];
    const seenFilenames = new Set<string>();

    for (const field of resolved.fields) {
      if (!field.filename) continue;
      const stat = await this.statRegularFile(resolved.dir, field.filename);
      const safeName = isSafeFilename(field.filename)
        ? field.filename
        : field.filename;
      entries.push(
        this.buildEntry(
          entity,
          recordId,
          resolved.dir,
          path.basename(safeName),
          field.type,
          field.field,
          stat,
        ),
      );
      seenFilenames.add(path.basename(field.filename).toLowerCase());
    }

    if (resolved.scanDir) {
      const files = await this.listDirFiles(resolved.dir);
      for (const filename of files) {
        if (seenFilenames.has(filename.toLowerCase())) continue;
        const stat = await this.statRegularFile(resolved.dir, filename);
        if (!stat) continue;
        const type = inferScannedDocumentType(filename);
        entries.push(
          this.buildEntry(entity, recordId, resolved.dir, filename, type, null, stat),
        );
        seenFilenames.add(filename.toLowerCase());
      }
    }

    entries.sort((a, b) => {
      const timeA = a.modifiedAt ?? '';
      const timeB = b.modifiedAt ?? '';
      if (timeA !== timeB) return timeB.localeCompare(timeA);
      if (a.field && !b.field) return -1;
      if (!a.field && b.field) return 1;
      return a.filename.localeCompare(b.filename);
    });

    return entries;
  }

  async listDocuments(input: ListDocumentsInput) {
    const entries = await this.collectEntries(input.entity, input.recordId);
    const filtered = input.documentType
      ? entries.filter((entry) => matchesDocumentType(entry, input.documentType!))
      : entries;

    return {
      entity: input.entity,
      recordId: input.recordId,
      documentType: input.documentType ?? null,
      total: filtered.length,
      returned: filtered.length,
      items: filtered,
      note:
        'Documents are read-only business attachments (bonDeCommande, bonDeLivraison, ficheExpedition, bonRetour, demandeAchat). Use read_document with the same entity, recordId and documentType or filename to extract text.',
    };
  }

  async readDocument(input: ReadDocumentInput) {
    if (input.offset < 0) {
      throw new AgentToolError('INVALID_INPUT', 'offset must be zero or greater.');
    }
    if (input.maxChars < 1) {
      throw new AgentToolError('INVALID_INPUT', 'maxChars must be at least 1.');
    }

    const entries = await this.collectEntries(input.entity, input.recordId);
    const label = ENTITY_LABELS[input.entity];
    let selected: DocumentEntry | undefined;
    let selectionNote: string | undefined;

    if (input.filename) {
      const wanted = input.filename.trim().toLowerCase();
      selected = entries.find(
        (entry) => entry.filename.toLowerCase() === wanted,
      );
      if (!selected) {
        const available = entries.length
          ? entries.map((entry) => `${entry.filename} (${entry.type})`).join(', ')
          : 'none';
        throw new AgentToolError(
          'NOT_FOUND',
          `${label} #${input.recordId} has no attached document named "${input.filename}". Available documents: ${available}.`,
          'Use list_documents to inspect available attachments and file names.',
        );
      }
      if (
        input.documentType &&
        !matchesDocumentType(selected, input.documentType)
      ) {
        throw new AgentToolError(
          'NOT_FOUND',
          `"${input.filename}" is not a ${input.documentType} document for ${label} #${input.recordId}.`,
          'Call list_documents to inspect the document types attached to this record.',
        );
      }
    } else if (input.documentType) {
      const matches = entries.filter((entry) => matchesDocumentType(entry, input.documentType!));
      if (matches.length === 0) {
        const available = entries.length
          ? entries.map((entry) => `${entry.filename} (${entry.type})`).join(', ')
          : 'none';
        throw new AgentToolError(
          'NOT_FOUND',
          `${label} #${input.recordId} has no ${input.documentType} document. Available documents: ${available}.`,
          'Use list_documents to inspect available attachments.',
        );
      }
      const existing = matches.filter((entry) => entry.exists);
      selected = existing[0] ?? matches[0];
      if (existing.length > 1) {
        selectionNote = `Multiple ${input.documentType} files exist for ${label} #${input.recordId}; reading the most recently modified file "${selected.filename}". Provide filename to read a different one.`;
      }
    } else {
      const existing = entries.filter((entry) => entry.exists);
      if (existing.length === 0) {
        if (entries.length > 0) {
          const available = entries
            .map((entry) => `${entry.filename} (${entry.type})`)
            .join(', ');
          throw new AgentToolError(
            'NOT_FOUND',
            `${label} #${input.recordId} references documents that are missing on disk: ${available}.`,
            'The record stores document names but the upload files are not present.',
          );
        }
        throw new AgentToolError(
          'NOT_FOUND',
          `${label} #${input.recordId} has no attached documents.`,
          'Use list_records/get_record to verify the record and its document fields.',
        );
      }
      if (existing.length === 1) {
        selected = existing[0];
      } else {
        const primaryExisting = existing.filter((entry) => entry.field !== null);
        if (primaryExisting.length === 1) {
          selected = primaryExisting[0];
        } else {
          const available = existing
            .map((entry) => `${entry.filename} (${entry.type})`)
            .join(', ');
          throw new AgentToolError(
            'AMBIGUOUS_DOCUMENT',
            `${label} #${input.recordId} has multiple documents: ${available}.`,
            'Provide documentType or filename to choose which document to read. Use list_documents to see all attachments.',
          );
        }
      }
    }

    if (!selected.exists) {
      throw new AgentToolError(
        'NOT_FOUND',
        `The document file "${selected.filename}" for ${label} #${input.recordId} is not present in the uploads folder.`,
        'Use list_documents to check which attachments exist on disk.',
      );
    }

    if (!selected.readable || !selected.format) {
      throw new AgentToolError(
        'UNSUPPORTED_DOCUMENT',
        `Text extraction is not supported for "${selected.filename}" (${selected.extension || 'unknown format'}).`,
        'Supported formats are PDF (best-effort text extraction), HTML, TXT, MD, CSV, JSON, XML and LOG.',
      );
    }

    const root = this.uploadsRoot();
    const target = path.resolve(root, selected.relativePath);
    if (target === root || !target.startsWith(root + path.sep)) {
      throw new BadRequestException('Invalid document path.');
    }

    let buffer: Buffer;
    try {
      const lstat = await fs.lstat(target);
      if (!lstat.isFile() || lstat.isSymbolicLink()) {
        throw new Error('Not a regular file');
      }
      buffer = await fs.readFile(target);
    } catch (error) {
      throw new AgentToolError(
        'NOT_FOUND',
        `Could not read document "${selected.filename}" for ${label} #${input.recordId}.`,
        'The upload file may have been removed or is not readable.',
      );
    }

    let fullText = '';
    let method = 'plain_text';
    try {
      if (selected.format === 'html') {
        fullText = htmlToText(buffer.toString('utf8'));
        method = 'html_to_text';
      } else if (selected.format === 'pdf') {
        fullText = extractPdfText(buffer);
        method = 'pdf_best_effort';
      } else {
        fullText = buffer.toString('utf8').replace(/^\uFEFF/, '');
        method = 'plain_text';
      }
    } catch {
      fullText = '';
    }

    const textLength = fullText.length;
    const start = Math.min(input.offset, textLength);
    const end = Math.min(textLength, start + input.maxChars);
    const text = fullText.slice(start, end);
    const truncated = end < textLength;

    const notes: string[] = [];
    if (selected.format === 'pdf') {
      notes.push(
        'PDF text extraction is best-effort: layout, OCR of scanned pages and unusual font encodings may reduce accuracy.',
      );
    }
    if (textLength === 0) {
      notes.push(
        'No readable text could be extracted from this file. It may be a scanned/image-only PDF or use an unsupported encoding.',
      );
    }
    if (truncated) {
      notes.push(
        `Text is paginated; request again with offset ${end} to read the remainder.`,
      );
    }

    return {
      document: selected,
      ...(selectionNote ? { selectionNote } : {}),
      extraction: {
        format: selected.format,
        method,
        textLength,
        offset: start,
        returnedChars: text.length,
        maxChars: input.maxChars,
        truncated,
        nextOffset: truncated ? end : null,
      },
      text,
      ...(notes.length ? { note: notes.join(' ') } : {}),
    };
  }
}
