import {
  AZURE_VIDEOS_CONTAINER,
  downloadBlobStream,
  getAzureBlobServiceClient,
  isAzureStorageConfigured,
  uploadBufferToAzure,
} from '@/src/lib/azure-storage';
import { getSupabaseAdminClient } from '@/src/lib/supabase/admin';

export interface StoredLogoConfig {
  placement: string;
  image_url: string;
  width_px: number;
  height_px: number;
  position_x: number;
  position_y: number;
  scale: number;
  updated_at?: string;
}

const LOGO_CONFIG_BLOB_PATH = 'site-assets/logos/configs.json';

async function streamToBuffer(readable: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of readable) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

async function readConfigsFromAzure(): Promise<Record<string, StoredLogoConfig>> {
  if (!isAzureStorageConfigured()) return {};
  try {
    const service = getAzureBlobServiceClient();
    if (!service) return {};
    const container = service.getContainerClient(AZURE_VIDEOS_CONTAINER);
    const blob = container.getBlockBlobClient(LOGO_CONFIG_BLOB_PATH);
    if (!(await blob.exists())) return {};
    const { readableStream } = await downloadBlobStream(LOGO_CONFIG_BLOB_PATH);
    if (!readableStream) return {};
    const buf = await streamToBuffer(readableStream);
    const parsed = JSON.parse(buf.toString('utf-8')) as Record<string, StoredLogoConfig>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

async function writeConfigsToAzure(map: Record<string, StoredLogoConfig>): Promise<void> {
  if (!isAzureStorageConfigured()) return;
  try {
    const payload = Buffer.from(JSON.stringify(map), 'utf-8');
    await uploadBufferToAzure(LOGO_CONFIG_BLOB_PATH, payload, 'application/json');
  } catch (err) {
    console.warn('[LogoConfigStore] Azure write notice:', err);
  }
}

export async function listStoredLogoConfigs(): Promise<StoredLogoConfig[]> {
  const merged = new Map<string, StoredLogoConfig>();

  // Load durable Azure backup first
  const azureMap = await readConfigsFromAzure();
  for (const [k, v] of Object.entries(azureMap)) {
    if (v && v.placement) {
      merged.set(k, v);
    }
  }

  // Overlay latest Supabase `logo_configs` rows if table exists
  try {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin.from('logo_configs').select('*');
    if (!error && Array.isArray(data)) {
      for (const row of data) {
        if (row && typeof row.placement === 'string') {
          merged.set(row.placement, {
            placement: row.placement,
            image_url: String(row.image_url || ''),
            width_px: Number(row.width_px || 160),
            height_px: Number(row.height_px || 48),
            position_x: Number(row.position_x || 0),
            position_y: Number(row.position_y || 0),
            scale: Number(row.scale || 1),
            updated_at: row.updated_at ? String(row.updated_at) : undefined,
          });
        }
      }
    }
  } catch {
    // Table may not be migrated yet; Azure store remains active
  }

  return Array.from(merged.values());
}

export async function saveStoredLogoConfig(cfg: StoredLogoConfig): Promise<StoredLogoConfig> {
  const normalized: StoredLogoConfig = {
    placement: cfg.placement,
    image_url: cfg.image_url,
    width_px: Number.isFinite(cfg.width_px) ? cfg.width_px : 160,
    height_px: Number.isFinite(cfg.height_px) ? cfg.height_px : 48,
    position_x: Math.max(-240, Math.min(240, Math.round(Number(cfg.position_x) || 0))),
    position_y: Math.max(-120, Math.min(120, Math.round(Number(cfg.position_y) || 0))),
    scale: Math.max(0.4, Math.min(2.5, Number(Number(cfg.scale || 1).toFixed(2)))),
    updated_at: new Date().toISOString(),
  };

  // Persist to Azure JSON store (always works even if logo_configs table is absent)
  const azureMap = await readConfigsFromAzure();
  azureMap[normalized.placement] = normalized;
  await writeConfigsToAzure(azureMap);

  // Also upsert to Supabase `logo_configs` if present
  try {
    const admin = getSupabaseAdminClient();
    await admin.from('logo_configs').upsert(normalized);
  } catch {
    // Ignore if table not created yet
  }

  return normalized;
}

export async function deleteStoredLogoConfig(placement: string): Promise<void> {
  const azureMap = await readConfigsFromAzure();
  if (placement in azureMap) {
    delete azureMap[placement];
    await writeConfigsToAzure(azureMap);
  }

  try {
    const admin = getSupabaseAdminClient();
    await admin.from('logo_configs').delete().eq('placement', placement);
  } catch {
    // Ignore if table not created yet
  }
}
