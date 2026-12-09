import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import type { AppDatabase } from '../db/database.ts';
import type { AppConfig } from '../config/env.ts';
import type { FileCategory } from '../models/types.ts';
import { generatePublicId, hmacSha256, sha256Hex, timingSafeEqualStrings } from '../utils/crypto.ts';
import { ApiError } from '../utils/http.ts';

interface MagicSignature {
  mimeType: string;
  extension: string;
  match: (buf: Buffer) => boolean;
}

const ALLOWED_SIGNATURES: MagicSignature[] = [
  {
    mimeType: 'image/jpeg',
    extension: 'jpg',
    match: (buf) => buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff,
  },
  {
    mimeType: 'image/png',
    extension: 'png',
    match: (buf) =>
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a,
  },
  {
    mimeType: 'image/webp',
    extension: 'webp',
    match: (buf) =>
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP',
  },
  {
    mimeType: 'application/pdf',
    extension: 'pdf',
    match: (buf) => buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-',
  },
];

export function detectMagicMimeType(buffer: Buffer): { mimeType: string; extension: string } | null {
  for (const sig of ALLOWED_SIGNATURES) {
    if (sig.match(buffer)) {
      return { mimeType: sig.mimeType, extension: sig.extension };
    }
  }
  return null;
}

export async function detectTemplateMimeType(
  buffer: Buffer,
  originalFilename: string
): Promise<{ mimeType: string; extension: string; sourceFormat: 'PDF' | 'DOCX' } | null> {
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return { mimeType: 'application/pdf', extension: 'pdf', sourceFormat: 'PDF' };
  }
  // ZIP / OOXML magic bytes PK\x03\x04
  if (buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04) {
    try {
      const zip = await JSZip.loadAsync(buffer);
      const hasContentTypes = Boolean(zip.file('[Content_Types].xml'));
      const hasWordDoc = Boolean(zip.file('word/document.xml'));
      if (hasContentTypes && hasWordDoc) {
        return {
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          extension: 'docx',
          sourceFormat: 'DOCX',
        };
      }
      if (originalFilename.toLowerCase().endsWith('.docx') && hasContentTypes) {
        return {
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          extension: 'docx',
          sourceFormat: 'DOCX',
        };
      }
    } catch {
      return null;
    }
  }
  return null;
}

export class StorageService {
  private readonly db: AppDatabase;
  private readonly config: AppConfig;
  private readonly baseDir: string;

  constructor(db: AppDatabase, config: AppConfig) {
    this.db = db;
    this.config = config;
    this.baseDir = path.resolve(config.storageRoot);
    fs.mkdirSync(this.baseDir, { recursive: true });
  }

  private persistValidatedFile(params: {
    ownerUserId: number;
    createdByUserId: number;
    category: FileCategory;
    originalFilename: string;
    buffer: Buffer;
    mimeType: string;
    extension: string;
  }) {
    const now = new Date();
    const year = String(now.getUTCFullYear());
    const month = String(now.getUTCMonth() + 1).padStart(2, '0');
    const safeFileName = `${crypto.randomUUID()}.${params.extension}`;
    const relativePath = path.join(params.category.toLowerCase(), year, month, safeFileName);
    const resolvedTarget = path.resolve(this.baseDir, relativePath);

    // Confinement check
    if (!resolvedTarget.startsWith(this.baseDir + path.sep)) {
      throw new ApiError(400, 'INVALID_STORAGE_PATH', 'Resolved file path escapes storage root');
    }

    fs.mkdirSync(path.dirname(resolvedTarget), { recursive: true });
    fs.writeFileSync(resolvedTarget, params.buffer, { mode: 0o600 });

    const publicId = generatePublicId('fil');
    const sha256 = sha256Hex(params.buffer);
    const sanitizedOriginalName = path.basename(params.originalFilename).slice(0, 180) || safeFileName;

    const result = this.db
      .prepare(`
        INSERT INTO stored_files (
          public_id, owner_user_id, category, original_filename,
          detected_mime_type, file_size_bytes, sha256_hash, relative_storage_path,
          is_private, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
      `)
      .run(
        publicId,
        params.ownerUserId,
        params.category,
        sanitizedOriginalName,
        params.mimeType,
        params.buffer.length,
        sha256,
        relativePath,
        params.createdByUserId
      );

    return {
      id: Number(result.lastInsertRowid),
      publicId,
      category: params.category,
      originalFilename: sanitizedOriginalName,
      mimeType: params.mimeType,
      sizeBytes: params.buffer.length,
      sha256,
    };
  }

  savePrivateFile(params: {
    ownerUserId: number;
    createdByUserId: number;
    category: FileCategory;
    originalFilename: string;
    buffer: Buffer;
  }) {
    if (!params.buffer || params.buffer.length === 0) {
      throw new ApiError(400, 'EMPTY_FILE', 'Uploaded file is empty');
    }
    if (params.buffer.length > this.config.maxUploadBytes) {
      throw new ApiError(
        413,
        'FILE_TOO_LARGE',
        `File size exceeds maximum limit of ${this.config.maxUploadBytes} bytes`
      );
    }

    const detected = detectMagicMimeType(params.buffer);
    if (!detected) {
      throw new ApiError(
        400,
        'UNSUPPORTED_FILE_TYPE',
        'File content does not match allowed types (JPEG, PNG, WEBP, PDF)'
      );
    }

    return this.persistValidatedFile({
      ...params,
      mimeType: detected.mimeType,
      extension: detected.extension,
    });
  }

  async savePrivateTemplateFile(params: {
    ownerUserId: number;
    createdByUserId: number;
    originalFilename: string;
    buffer: Buffer;
  }) {
    if (!params.buffer || params.buffer.length === 0) {
      throw new ApiError(400, 'EMPTY_FILE', 'Uploaded template file is empty');
    }
    if (params.buffer.length > this.config.maxUploadBytes) {
      throw new ApiError(
        413,
        'FILE_TOO_LARGE',
        `Template file size exceeds maximum limit of ${this.config.maxUploadBytes} bytes`
      );
    }

    const detected = await detectTemplateMimeType(params.buffer, params.originalFilename);
    if (!detected) {
      throw new ApiError(
        400,
        'UNSUPPORTED_TEMPLATE_FORMAT',
        'Template file must be a valid DOCX (OOXML Word document) or PDF file'
      );
    }

    const stored = this.persistValidatedFile({
      ownerUserId: params.ownerUserId,
      createdByUserId: params.createdByUserId,
      category: 'DOCUMENT_TEMPLATE',
      originalFilename: params.originalFilename,
      buffer: params.buffer,
      mimeType: detected.mimeType,
      extension: detected.extension,
    });

    return {
      ...stored,
      sourceFormat: detected.sourceFormat,
    };
  }

  createSignedDownloadUrl(filePublicId: string, ttlSeconds = 300): { url: string; expiresAt: string } {
    const expiresEpoch = Math.floor(Date.now() / 1000) + Math.min(Math.max(ttlSeconds, 30), 3600);
    const sig = hmacSha256(`${filePublicId}:${expiresEpoch}`, this.config.fileUrlSecret);
    return {
      url: `/api/v1/files/${filePublicId}/download?expires=${expiresEpoch}&sig=${sig}`,
      expiresAt: new Date(expiresEpoch * 1000).toISOString(),
    };
  }

  verifySignedDownload(filePublicId: string, expires: string, sig: string): boolean {
    const expiresEpoch = Number(expires);
    if (!Number.isFinite(expiresEpoch) || expiresEpoch < Math.floor(Date.now() / 1000)) {
      return false;
    }
    const expected = hmacSha256(`${filePublicId}:${expiresEpoch}`, this.config.fileUrlSecret);
    return timingSafeEqualStrings(sig, expected);
  }

  getFileMetadataByPublicId(publicId: string) {
    return this.db
      .prepare(`
        SELECT id, public_id, owner_user_id, category, original_filename,
               detected_mime_type, file_size_bytes, sha256_hash, relative_storage_path, created_at
        FROM stored_files
        WHERE public_id = ? AND deleted_at IS NULL
      `)
      .get(publicId) as
      | {
          id: number;
          public_id: string;
          owner_user_id: number;
          category: FileCategory;
          original_filename: string;
          detected_mime_type: string;
          file_size_bytes: number;
          sha256_hash: string;
          relative_storage_path: string;
          created_at: string;
        }
      | undefined;
  }

  readPrivateFileBuffer(relativeStoragePath: string): Buffer {
    const resolved = path.resolve(this.baseDir, relativeStoragePath);
    if (!resolved.startsWith(this.baseDir + path.sep)) {
      throw new ApiError(403, 'FORBIDDEN_PATH', 'Invalid private file path');
    }
    if (!fs.existsSync(resolved)) {
      throw new ApiError(404, 'FILE_BINARY_MISSING', 'Stored file binary not found');
    }
    return fs.readFileSync(resolved);
  }
}
