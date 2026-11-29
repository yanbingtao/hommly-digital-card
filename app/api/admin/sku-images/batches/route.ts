import { NextResponse } from 'next/server';
import { z } from 'zod';
import { randomUUID } from 'crypto';
import { skuAccess } from '@/lib/sku-images/auth';
import { skuStore } from '@/lib/sku-images/store';
import { batchBrandSnapshot } from '@/lib/sku-images/brand-assets';
import {
  SKU_BUCKET,
  SKU_MODELS,
  buildAutoBatchName,
  buildPhotoSku,
  normalizeNameStickerText,
  skuVariants,
  validatePhotoBatchInputs,
} from '@/lib/sku-images/types';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const photoSchema = z.object({
  fileName: z.string().trim().min(1).max(200),
  contentType: z.string().trim().max(200).optional().default(''),
  size: z.number().int().positive().max(100 * 1024 * 1024),
});

const schema = z.object({
  theme: z.string().trim().max(200).optional().default(''),
  nameStickerText: z.string().trim().max(120).optional().default(''),
  model: z.enum(SKU_MODELS),
  quality: z.enum(['low','medium','high','xhigh','max']),
  photos: z.array(photoSchema).min(1).max(100),
});

export async function GET() {
  const denied=await skuAccess(); if(denied)return denied;
  return NextResponse.json({batches:[]},{headers:{'Cache-Control':'no-store'}});
}
export async function POST(request:Request) {
  const denied=await skuAccess(request); if(denied)return denied;
  try {
    const body=schema.parse(await request.json());
    const issues=validatePhotoBatchInputs(body.photos, body.theme);
    if(issues.length)return NextResponse.json({error:issues.join('\n')},{status:400});
    if(!body.model.startsWith('gpt-image-2.5') && ['xhigh','max'].includes(body.quality))return NextResponse.json({error:'This quality is only supported with GPT Image 2.5.'},{status:400});
    const id=randomUUID();
    const normalizedTheme=body.theme.trim();
    const nameStickerText=normalizeNameStickerText(body.nameStickerText);
    const rows=body.photos.map((photo,index)=>({
      sourceId: randomUUID(),
      row: {
        sku: buildPhotoSku(photo.fileName,index),
        imageFile: photo.fileName,
        originalFileName: photo.fileName,
        theme: normalizedTheme,
        nameStickerText,
        notes: '',
      },
      photo,
    }));
    const brand=await batchBrandSnapshot(rows.map((entry)=>entry.row), 'photo_only');
    const paths=rows.map((entry)=>({
      sourceId: entry.sourceId,
      fileName: entry.photo.fileName,
      path:`${id}/sources/${entry.sourceId}.png`
    }));
    const batch={
      id,
      workflow:'photo_only',
      name:buildAutoBatchName(normalizedTheme),
      theme:normalizedTheme || 'Warm Neutral',
      name_sticker_text:nameStickerText,
      source_count:rows.length,
      model:body.model,
      quality:body.quality,
      ...brand
    };
    const {error:batchError}=await skuStore().from('sku_image_batches').insert(batch);
    if(batchError)throw new Error('SKU storage is not ready. Apply the isolated SKU migration.');
    const jobs=rows.flatMap((entry)=>
      skuVariants(entry.row,'photo_only').map((variant)=>({
        batch_id:id,
        source_id:entry.sourceId,
        sku:entry.row.sku,
        variant,
        input:entry.row,
        source_path:`${id}/sources/${entry.sourceId}.png`,
        status:'queued'
      }))
    );
    const {error:jobError}=await skuStore().from('sku_image_jobs').insert(jobs);
    if(jobError)throw new Error('Unable to create SKU tasks.');
    const uploads=[];
    for(const entry of paths){
      const {data,error}=await skuStore().storage.from(SKU_BUCKET).createSignedUploadUrl(entry.path);
      if(error || !data)throw new Error('Unable to issue private upload URLs.');
      uploads.push({...entry,token:data.token});
    }
    return NextResponse.json({batchId:id,uploads,batchName:batch.name});
  }catch(error){return NextResponse.json({error:error instanceof z.ZodError?'Invalid batch input.':error instanceof Error?error.message:'Unable to create batch.'},{status:400});}
}
