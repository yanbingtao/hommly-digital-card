export const SKU_BUCKET = 'sku-images';
export const SKU_MODELS = ['gpt-image-2.5-sunburst', 'gpt-image-2.5-flare', 'gpt-image-2', 'gpt-image-1.5'] as const;
export const SKU_COLUMNS = ['Image File', 'Product Name', 'Item Type', 'Halal', 'Name Sticker', 'Sticker Limit', 'Special Notes'] as const;

export type SkuWorkflow = 'excel_legacy' | 'photo_only';
export type LegacySkuVariant = 'with-sticker' | 'without-sticker';
export type PhotoOnlySkuVariant = 'photo-only';
export type SkuVariant = LegacySkuVariant | PhotoOnlySkuVariant;

export type LegacySkuInput = {
  sku: string;
  nameSticker?: boolean;
  imageFile: string;
  productName: string;
  halal: boolean;
  stickerLimit: number;
  theme: string;
  notes: string;
  itemType: string;
};

export type PhotoOnlySkuInput = {
  sku: string;
  imageFile: string;
  originalFileName: string;
  theme: string;
  nameStickerText: string;
  notes: string;
};

export type SkuInput = LegacySkuInput | PhotoOnlySkuInput;
export type SkuStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'needs_review';
export type SkuJob = {
  id: string;
  batch_id: string;
  source_id: string;
  sku: string;
  variant: SkuVariant;
  status: SkuStatus;
  input: SkuInput;
  source_path: string;
  base_path: string | null;
  output_path: string | null;
  error: string | null;
  request_id: string | null;
  started_at: string | null;
  completed_at: string | null;
  outputUrl?: string;
};
export type SkuBatch = {
  id: string;
  name: string;
  model: string;
  quality: string;
  workflow?: SkuWorkflow;
  theme?: string | null;
  name_sticker_text?: string | null;
  source_count?: number | null;
  logo_path: string;
  halal_path: string | null;
  expires_at?: string;
  cleanup_started_at?: string | null;
  logo_asset_id?: string | null;
  halal_asset_id?: string | null;
  uploads_ready: boolean;
  created_at: string;
};

export type PhotoBatchSource = {
  sourceId: string;
  sku: string;
  originalFileName: string;
  uploadName: string;
  contentType: string;
  size: number;
};

export function isPhotoOnlyInput(input: SkuInput): input is PhotoOnlySkuInput {
  return 'originalFileName' in input && 'nameStickerText' in input;
}

export function isLegacyInput(input: SkuInput): input is LegacySkuInput {
  return !isPhotoOnlyInput(input);
}

export function matchSkuImage(expected: string, files: string[]): string | null {
  if (files.includes(expected)) return expected;
  let matches = files.filter(n => n.toLowerCase() === expected.toLowerCase());
  if (!matches.length) matches = files.filter(n => n.replace(/\.[^.]+$/, '').toLowerCase() === expected.replace(/\.[^.]+$/, '').toLowerCase());
  return matches.length === 1 ? matches[0] : null;
}

export function validateSkuInputs(rows: SkuInput[]): string[] {
  const errors: string[] = []; const seen = new Set<string>();
  if (!rows.length || rows.length > 100) errors.push('Use 1–100 source rows per batch. Each produces two images.');
  rows.forEach((r, i) => {
    if (!isLegacyInput(r)) {
      errors.push(`Row ${i + 2}: photo-only inputs are not valid for the legacy Excel validator.`);
      return;
    }
    const prefix = `Row ${i + 2}`;
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/.test(r.sku)) errors.push(`${prefix}: invalid SKU.`);
    if (seen.has(r.sku.toLowerCase())) errors.push(`${prefix}: duplicate SKU.`);
    seen.add(r.sku.toLowerCase());
    if (!(r.productName.trim() || r.itemType.trim()) || !r.theme.trim() || !r.imageFile.trim()) errors.push(`${prefix}: image filename, item type (or product name) and theme are required.`);
    if (!Number.isInteger(r.stickerLimit) || r.stickerLimit < 1 || r.stickerLimit > 100) errors.push(`${prefix}: Sticker Limit must be 1–100.`);
    if (r.productName.length > 200 || r.theme.length > 200 || r.notes.length > 3000 || r.itemType.length > 200 || r.imageFile.length > 200) errors.push(`${prefix}: text too long.`);
  });
  return errors;
}

export function normalizeNameStickerText(input: string | null | undefined): string {
  const value = (input ?? '').trim();
  return value || 'From Alex';
}

export function sanitizePhotoSkuBase(fileName: string): string {
  const base = fileName.replace(/\.[^.]+$/, '').trim();
  const slug = base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || 'photo';
}

export function buildPhotoSku(fileName: string, index: number): string {
  return `${sanitizePhotoSkuBase(fileName)}-${String(index + 1).padStart(3, '0')}`;
}

export function buildAutoBatchName(theme: string, now: Date = new Date()): string {
  const normalizedTheme = theme.trim() || 'Warm Neutral';
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${normalizedTheme} - ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

export function validatePhotoBatchInputs(
  photos: Array<{ fileName: string; contentType: string; size: number }>,
  theme: string
): string[] {
  const errors: string[] = [];
  if (!photos.length || photos.length > 100) errors.push('Use 1–100 photos per batch.');
  photos.forEach((photo, index) => {
    const prefix = `Photo ${index + 1}`;
    if (!photo.fileName.trim()) errors.push(`${prefix}: filename is required.`);
    if (photo.fileName.length > 200) errors.push(`${prefix}: filename is too long.`);
    if (!photo.size || photo.size <= 0) errors.push(`${prefix}: file is empty.`);
    if (photo.size > 100 * 1024 * 1024) errors.push(`${prefix}: exceeds 100 MB.`);
    if (photo.contentType && !/^image\//i.test(photo.contentType)) {
      errors.push(`${prefix}: must be an image.`);
    }
  });
  if (theme.length > 200) errors.push('Theme is too long.');
  return errors;
}

export function skuVariants(row: SkuInput, workflow: SkuWorkflow = 'excel_legacy'): SkuVariant[] {
  if (workflow === 'photo_only') return ['photo-only'];
  return isLegacyInput(row) && row.nameSticker === false
    ? ['without-sticker']
    : ['with-sticker', 'without-sticker'];
}
