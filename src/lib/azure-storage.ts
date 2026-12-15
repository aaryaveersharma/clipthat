import {
  BlobServiceClient,
  StorageSharedKeyCredential,
  generateBlobSASQueryParameters,
  BlobSASPermissions,
} from '@azure/storage-blob';
import { Readable } from 'node:stream';
import zlib from 'node:zlib';

export const AZURE_VIDEOS_CONTAINER = 'clipthat-videos';

let blobServiceClientInstance: BlobServiceClient | null = null;

export function getAzureBlobServiceClient(): BlobServiceClient | null {
  if (blobServiceClientInstance) return blobServiceClientInstance;
  const connStr = process.env.AZURE_STORAGE_CONNECTION_STRING;
  if (!connStr) {
    return null;
  }
  blobServiceClientInstance = BlobServiceClient.fromConnectionString(connStr);
  return blobServiceClientInstance;
}

export function isAzureStorageConfigured(): boolean {
  return !!process.env.AZURE_STORAGE_CONNECTION_STRING;
}

/**
 * Ensures the private container exists in Azure Blob Storage
 */
export async function ensureAzureVideosContainer(): Promise<void> {
  const service = getAzureBlobServiceClient();
  if (!service) throw new Error('Azure Blob Storage connection string is not configured.');
  const containerClient = service.getContainerClient(AZURE_VIDEOS_CONTAINER);
  await containerClient.createIfNotExists();
}

/**
 * Build predictable blob storage path for a generation asset
 * Format: users/{userId}/generations/{generationId}/{fileName}
 */
export function buildGenerationBlobPath(
  userId: string,
  generationId: string,
  fileName: string
): string {
  const cleanUser = userId.trim();
  const cleanGen = generationId.trim();
  const cleanFile = fileName.trim().replace(/^\/+/, '');
  return `users/${cleanUser}/generations/${cleanGen}/${cleanFile}`;
}

/**
 * Upload a Buffer to Azure Blob Storage
 */
export async function uploadBufferToAzure(
  blobPath: string,
  buffer: Buffer,
  contentType: string = 'video/mp4'
): Promise<string> {
  const service = getAzureBlobServiceClient();
  if (!service) throw new Error('Azure Blob Storage connection string is not configured.');
  await ensureAzureVideosContainer();

  const containerClient = service.getContainerClient(AZURE_VIDEOS_CONTAINER);
  const blockBlobClient = containerClient.getBlockBlobClient(blobPath);

  await blockBlobClient.uploadData(buffer, {
    blobHTTPHeaders: {
      blobContentType: contentType,
      blobContentDisposition: `inline; filename="${blobPath.split('/').pop() || 'video.mp4'}"`,
    },
  });

  return blockBlobClient.url;
}

/**
 * Upload a Node.js Readable stream or fetch Response stream to Azure Blob Storage
 */
export async function uploadStreamToAzure(
  blobPath: string,
  stream: NodeJS.ReadableStream | ReadableStream,
  contentType: string = 'video/mp4'
): Promise<string> {
  const service = getAzureBlobServiceClient();
  if (!service) throw new Error('Azure Blob Storage connection string is not configured.');
  await ensureAzureVideosContainer();

  const containerClient = service.getContainerClient(AZURE_VIDEOS_CONTAINER);
  const blockBlobClient = containerClient.getBlockBlobClient(blobPath);

  let nodeReadable: Readable;
  if (stream instanceof Readable) {
    nodeReadable = stream;
  } else {
    // Convert Web ReadableStream to Node.js Readable
    // @ts-expect-error Web ReadableStream to Node Readable conversion
    nodeReadable = Readable.fromWeb(stream);
  }

  await blockBlobClient.uploadStream(nodeReadable, 4 * 1024 * 1024, 4, {
    blobHTTPHeaders: {
      blobContentType: contentType,
      blobContentDisposition: `inline; filename="${blobPath.split('/').pop() || 'video.mp4'}"`,
    },
  });

  return blockBlobClient.url;
}

/**
 * Generate a secure, time-limited Read SAS URL for a private blob
 */
export function generateAzureBlobSasUrl(
  blobPath: string,
  expiresInSeconds: number = 3600,
  options?: {
    contentDisposition?: string;
    contentType?: string;
  }
): string | null {
  const connStr = process.env.AZURE_STORAGE_CONNECTION_STRING;
  if (!connStr) return null;

  try {
    // Extract account name and key from connection string
    const matchAccount = connStr.match(/AccountName=([^;]+)/i);
    const matchKey = connStr.match(/AccountKey=([^;]+)/i);
    const matchEndpoint = connStr.match(/DefaultEndpointsProtocol=([^;]+)/i);
    const matchSuffix = connStr.match(/EndpointSuffix=([^;]+)/i);

    const accountName = matchAccount?.[1];
    const accountKey = process.env.AZURE_STORAGE_ACCOUNT_KEY || matchKey?.[1];

    if (!accountName || !accountKey) {
      return null;
    }

    const sharedKeyCredential = new StorageSharedKeyCredential(accountName, accountKey);
    const expiresOn = new Date(Date.now() + expiresInSeconds * 1000);
    const startsOn = new Date(Date.now() - 60 * 1000); // 1 minute clock drift margin

    const sasToken = generateBlobSASQueryParameters(
      {
        containerName: AZURE_VIDEOS_CONTAINER,
        blobName: blobPath,
        permissions: BlobSASPermissions.parse('r'),
        startsOn,
        expiresOn,
        protocol: 'https' as any,
        ...(options?.contentDisposition ? { contentDisposition: options.contentDisposition } : {}),
        ...(options?.contentType ? { contentType: options.contentType } : {}),
      },
      sharedKeyCredential
    ).toString();

    const protocol = matchEndpoint?.[1] || 'https';
    const suffix = matchSuffix?.[1] || 'core.windows.net';
    return `${protocol}://${accountName}.blob.${suffix}/${AZURE_VIDEOS_CONTAINER}/${blobPath}?${sasToken}`;
  } catch (err) {
    console.error('Failed to generate Azure SAS URL:', err);
    return null;
  }
}

export interface ParsedHttpRange {
  start: number;
  end: number;
  offset: number;
  count: number;
}

export function parseHttpRangeHeader(
  rangeHeader: string | null | undefined,
  totalLength: number
): ParsedHttpRange | 'unsatisfiable' | null {
  if (!rangeHeader || !Number.isFinite(totalLength) || totalLength <= 0) return null;
  const trimmed = rangeHeader.trim();
  const match = trimmed.match(/^bytes=(\d*)-(\d*)$/i);
  if (!match) return null;

  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return 'unsatisfiable';

  let start: number;
  let end: number;

  if (!rawStart) {
    // Suffix byte-range: bytes=-500
    const suffixLen = Number(rawEnd);
    if (!Number.isFinite(suffixLen) || suffixLen <= 0) return 'unsatisfiable';
    start = Math.max(0, totalLength - suffixLen);
    end = totalLength - 1;
  } else {
    start = Number(rawStart);
    end = rawEnd ? Math.min(totalLength - 1, Number(rawEnd)) : totalLength - 1;
  }

  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    start >= totalLength ||
    end < start
  ) {
    return 'unsatisfiable';
  }

  return {
    start,
    end,
    offset: start,
    count: end - start + 1,
  };
}

/**
 * Download a blob (full or HTTP Range 206) as a Node.js Readable stream for same-origin streaming
 */
export async function downloadBlobStream(blobPath: string, rangeHeader?: string | null) {
  const service = getAzureBlobServiceClient();
  if (!service) throw new Error('Azure Blob Storage is not configured.');
  const containerClient = service.getContainerClient(AZURE_VIDEOS_CONTAINER);
  const blockBlobClient = containerClient.getBlockBlobClient(blobPath);

  const props = await blockBlobClient.getProperties();
  const totalLength = typeof props.contentLength === 'number' ? props.contentLength : undefined;
  const parsedRange =
    typeof totalLength === 'number' ? parseHttpRangeHeader(rangeHeader, totalLength) : null;

  if (parsedRange === 'unsatisfiable') {
    return {
      status: 416 as const,
      readableStream: undefined,
      contentLength: 0,
      totalLength,
      contentType: props.contentType,
    };
  }

  if (parsedRange) {
    const downloadResponse = await blockBlobClient.download(parsedRange.offset, parsedRange.count);
    return {
      status: 206 as const,
      readableStream: downloadResponse.readableStreamBody,
      contentLength: parsedRange.count,
      totalLength,
      rangeStart: parsedRange.start,
      rangeEnd: parsedRange.end,
      contentType: props.contentType || downloadResponse.contentType,
    };
  }

  const downloadResponse = await blockBlobClient.download(0);
  return {
    status: 200 as const,
    readableStream: downloadResponse.readableStreamBody,
    contentLength: totalLength ?? downloadResponse.contentLength,
    totalLength: totalLength ?? downloadResponse.contentLength,
    contentType: props.contentType || downloadResponse.contentType,
  };
}

/**
 * List existing blob names for a user (single paged call for history) or specific generation
 */
export async function listGenerationBlobPaths(prefix: string): Promise<Set<string>> {
  const names = new Set<string>();
  const service = getAzureBlobServiceClient();
  if (!service) return names;
  try {
    const containerClient = service.getContainerClient(AZURE_VIDEOS_CONTAINER);
    for await (const blob of containerClient.listBlobsFlat({ prefix })) {
      names.add(blob.name);
    }
  } catch (err) {
    console.warn('[AzureStorage] listGenerationBlobPaths failed:', err);
  }
  return names;
}

/**
 * Convert a Node.js Readable stream into a Web ReadableStream safely
 */
export function nodeStreamToWebReadable(nodeStream: NodeJS.ReadableStream): ReadableStream<Uint8Array> {
  if (nodeStream instanceof Readable) {
    return Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>;
  }
  return new ReadableStream<Uint8Array>({
    start(controller) {
      nodeStream.on('data', (chunk: Buffer | Uint8Array) => {
        controller.enqueue(new Uint8Array(chunk));
      });
      nodeStream.on('end', () => controller.close());
      nodeStream.on('error', (err) => controller.error(err));
    },
  });
}

function makeDosTimeDate(date = new Date()): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, date.getUTCFullYear());
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  const hours = date.getUTCHours();
  const minutes = date.getUTCMinutes();
  const seconds = Math.floor(date.getUTCSeconds() / 2);
  const dosTime = (hours << 11) | (minutes << 5) | seconds;
  const dosDate = ((year - 1980) << 9) | (month << 5) | day;
  return { dosTime, dosDate };
}

/**
 * Streams a valid uncompressed ZIP_STORED archive directly from existing Azure MP4 blobs
 * using ZIP Data Descriptors (flag 0x0808) + native zlib.crc32 with zero full-file RAM buffering.
 */
export function createStreamingZipFromAzureBlobs(
  entries: Array<{ entryName: string; blobPath: string }>
): ReadableStream<Uint8Array> {
  const service = getAzureBlobServiceClient();
  if (!service) throw new Error('Azure Blob Storage is not configured.');
  const containerClient = service.getContainerClient(AZURE_VIDEOS_CONTAINER);
  const crc32Fn = (zlib as unknown as { crc32: (d: Uint8Array | Buffer, v?: number) => number }).crc32;
  const { dosTime, dosDate } = makeDosTimeDate();

  async function* generateZipBytes(): AsyncGenerator<Uint8Array> {
    const centralDirRecords: Array<{
      nameBuf: Buffer;
      crc: number;
      size: number;
      localHeaderOffset: number;
    }> = [];
    let offset = 0;

    for (const entry of entries) {
      const blockBlobClient = containerClient.getBlockBlobClient(entry.blobPath);
      const exists = await blockBlobClient.exists();
      if (!exists) continue;

      const nameBuf = Buffer.from(entry.entryName, 'utf-8');
      const localHeaderOffset = offset;

      // Local File Header (30 bytes + filename): Method 0 (STORED), Flag 0x0808 (Data Descriptor + UTF-8)
      const localHeader = Buffer.alloc(30);
      localHeader.writeUInt32LE(0x04034b50, 0);
      localHeader.writeUInt16LE(20, 4); // version needed: 2.0
      localHeader.writeUInt16LE(0x0808, 6); // UTF-8 + bit 3 data descriptor
      localHeader.writeUInt16LE(0, 8); // compression method: 0 (STORED)
      localHeader.writeUInt16LE(dosTime, 10);
      localHeader.writeUInt16LE(dosDate, 12);
      localHeader.writeUInt32LE(0, 14); // crc-32 written in data descriptor
      localHeader.writeUInt32LE(0, 18); // compressed size written in data descriptor
      localHeader.writeUInt32LE(0, 22); // uncompressed size written in data descriptor
      localHeader.writeUInt16LE(nameBuf.length, 26);
      localHeader.writeUInt16LE(0, 28); // extra len

      yield localHeader;
      yield nameBuf;
      offset += 30 + nameBuf.length;

      const dl = await blockBlobClient.download(0);
      const stream = dl.readableStreamBody;
      let runningCrc = 0;
      let size = 0;
      if (stream) {
        for await (const chunk of stream as AsyncIterable<Buffer | Uint8Array>) {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          runningCrc = crc32Fn(buf, runningCrc) >>> 0;
          size += buf.length;
          offset += buf.length;
          yield buf;
        }
      }

      // Data Descriptor (16 bytes)
      const dataDesc = Buffer.alloc(16);
      dataDesc.writeUInt32LE(0x08074b50, 0);
      dataDesc.writeUInt32LE(runningCrc >>> 0, 4);
      dataDesc.writeUInt32LE(size >>> 0, 8);
      dataDesc.writeUInt32LE(size >>> 0, 12);
      yield dataDesc;
      offset += 16;

      centralDirRecords.push({
        nameBuf,
        crc: runningCrc >>> 0,
        size: size >>> 0,
        localHeaderOffset,
      });
    }

    const centralDirOffset = offset;
    let centralDirSize = 0;

    for (const rec of centralDirRecords) {
      const cdHeader = Buffer.alloc(46);
      cdHeader.writeUInt32LE(0x02014b50, 0);
      cdHeader.writeUInt16LE(20, 4); // version made by
      cdHeader.writeUInt16LE(20, 6); // version needed
      cdHeader.writeUInt16LE(0x0808, 8); // flags
      cdHeader.writeUInt16LE(0, 10); // STORED
      cdHeader.writeUInt16LE(dosTime, 12);
      cdHeader.writeUInt16LE(dosDate, 14);
      cdHeader.writeUInt32LE(rec.crc, 16);
      cdHeader.writeUInt32LE(rec.size, 20);
      cdHeader.writeUInt32LE(rec.size, 24);
      cdHeader.writeUInt16LE(rec.nameBuf.length, 28);
      cdHeader.writeUInt16LE(0, 30); // extra len
      cdHeader.writeUInt16LE(0, 32); // comment len
      cdHeader.writeUInt16LE(0, 34); // disk start
      cdHeader.writeUInt16LE(0, 36); // internal attrs
      cdHeader.writeUInt32LE(0, 38); // external attrs
      cdHeader.writeUInt32LE(rec.localHeaderOffset >>> 0, 42);

      yield cdHeader;
      yield rec.nameBuf;
      centralDirSize += 46 + rec.nameBuf.length;
    }

    // End of Central Directory (22 bytes)
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(0, 4); // disk number
    eocd.writeUInt16LE(0, 6); // start disk
    eocd.writeUInt16LE(centralDirRecords.length, 8);
    eocd.writeUInt16LE(centralDirRecords.length, 10);
    eocd.writeUInt32LE(centralDirSize >>> 0, 12);
    eocd.writeUInt32LE(centralDirOffset >>> 0, 16);
    eocd.writeUInt16LE(0, 20); // comment len
    yield eocd;
  }

  return Readable.toWeb(Readable.from(generateZipBytes())) as ReadableStream<Uint8Array>;
}

