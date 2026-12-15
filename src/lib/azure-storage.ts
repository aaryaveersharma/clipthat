import {
  BlobServiceClient,
  StorageSharedKeyCredential,
  generateBlobSASQueryParameters,
  BlobSASPermissions,
} from '@azure/storage-blob';
import { Readable } from 'node:stream';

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

/**
 * Download a blob as a Node.js Readable stream for proxying / downloading
 */
export async function downloadBlobStream(blobPath: string) {
  const service = getAzureBlobServiceClient();
  if (!service) throw new Error('Azure Blob Storage is not configured.');
  const containerClient = service.getContainerClient(AZURE_VIDEOS_CONTAINER);
  const blockBlobClient = containerClient.getBlockBlobClient(blobPath);

  const downloadResponse = await blockBlobClient.download(0);
  return {
    readableStream: downloadResponse.readableStreamBody,
    contentLength: downloadResponse.contentLength,
    contentType: downloadResponse.contentType,
  };
}
