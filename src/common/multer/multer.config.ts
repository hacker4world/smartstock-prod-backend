// src/common/multer/multer.config.ts
import path, { extname, join } from 'path';
import { diskStorage } from 'multer';
import { existsSync, mkdirSync } from 'fs';
import { BadRequestException } from '@nestjs/common';

const uploadsDir = join(process.cwd(), 'uploads');

// Ensure uploads directory exists
if (!existsSync(uploadsDir)) {
  mkdirSync(uploadsDir, { recursive: true });
}

export const multerOptions = {
  storage: diskStorage({
    destination: (_req, _file, callback) => {
      callback(null, uploadsDir);
    },
    filename: (_req, file, callback) => {
      const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
      const ext = extname(file.originalname);
      callback(null, `${uniqueSuffix}${ext}`);
    },
  }),
  fileFilter: (_req, file, callback) => {
    // Accept PDF and common document types
    const allowedMimeTypes = ['application/pdf'];
    if (allowedMimeTypes.includes(file.mimetype)) {
      callback(null, true);
    } else {
      callback(
        new BadRequestException(
          `Type de fichier non supporté: ${file.mimetype}. Seuls les PDF sont acceptés.`,
        ),
        false,
      );
    }
  },
  limits: {
    fileSize: 10 * 1024 * 1024, // 10 MB per file
  },
};

export function getUploadsDir(
  type: 'entrees' | 'sorties' | 'demandes' | 'retours' | 'achats',
  id: number,
): string {
  return path.join(uploadsDir, type, String(id));
}

export const AI_DOCUMENTS_SUBDIR = 'ai-documents';
const aiDocumentsDir = join(uploadsDir, AI_DOCUMENTS_SUBDIR);

if (!existsSync(aiDocumentsDir)) {
  mkdirSync(aiDocumentsDir, { recursive: true });
}

export function getAiDocumentsDir(): string {
  return aiDocumentsDir;
}

const ALLOWED_AI_DOCUMENT_EXTENSIONS = new Set([
  '.pdf',
  '.txt',
  '.md',
  '.csv',
  '.json',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
]);

export const aiDocumentMulterOptions = {
  storage: diskStorage({
    destination: (_req, _file, callback) => {
      if (!existsSync(aiDocumentsDir)) {
        mkdirSync(aiDocumentsDir, { recursive: true });
      }
      callback(null, aiDocumentsDir);
    },
    filename: (_req, file, callback) => {
      const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
      const ext = extname(file.originalname).toLowerCase();
      callback(null, `${uniqueSuffix}${ext}`);
    },
  }),
  fileFilter: (_req, file, callback) => {
    const ext = extname(file.originalname).toLowerCase();
    if (ALLOWED_AI_DOCUMENT_EXTENSIONS.has(ext)) {
      callback(null, true);
    } else {
      callback(
        new BadRequestException(
          `Format de fichier non supporté (${ext || file.mimetype}). Formats acceptés : PDF, TXT, MD, CSV, JSON, DOC/DOCX, XLS/XLSX, PPT/PPTX, PNG, JPG, WEBP.`,
        ),
        false,
      );
    }
  },
  limits: {
    fileSize: 20 * 1024 * 1024, // 20 MB per file
  },
};
