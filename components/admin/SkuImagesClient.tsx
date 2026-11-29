'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@supabase/supabase-js';
import { ImagePlus, Upload, X } from 'lucide-react';
import { AdminLogoutButton } from './AdminLogoutButton';
import {
  SKU_BUCKET,
  SKU_MODELS,
  normalizeNameStickerText,
  type PhotoOnlySkuInput,
  type SkuBatch,
  type SkuJob,
  type SkuWorkflow,
} from '@/lib/sku-images/types';

async function api(path:string,body?:unknown){
  const response=await fetch(`/api/admin/sku-images/${path}`,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'});
  const text=await response.text();let data;
  try{data=JSON.parse(text);}catch{throw new Error(`Server request failed (${response.status}). Check deployment configuration.`);}
  if(!response.ok)throw new Error(data.error || 'Request failed.');return data;
}
async function normalize(file:File):Promise<Blob>{
  if(file.size>100*1024*1024)throw new Error(`${file.name}: exceeds 100 MB.`);
  let source:Blob=file;
  if(/\.(heic|heif)$/i.test(file.name)||/hei[cf]/i.test(file.type)){
    const heic=(await import('heic2any')).default;const result=await heic({blob:file,toType:'image/png'});source=Array.isArray(result)?result[0]:result;
  }
  const url=URL.createObjectURL(source);
  try{
    const image=new Image();image.src=url;await new Promise<void>((resolve,reject)=>{image.onload=()=>resolve();image.onerror=()=>reject(new Error(`${file.name}: cannot decode original image.`));});
    if(image.naturalWidth*image.naturalHeight>100_000_000)throw new Error(`${file.name}: image too large to decode.`);
    const scale=Math.min(1,2048/Math.max(image.naturalWidth,image.naturalHeight));
    const canvas=document.createElement('canvas');canvas.width=Math.round(image.naturalWidth*scale);canvas.height=Math.round(image.naturalHeight*scale);
    canvas.getContext('2d')!.drawImage(image,0,0,canvas.width,canvas.height);
    const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('Image conversion failed.')),'image/png'));
    if(blob.size>20*1024*1024)throw new Error(`${file.name}: normalized image exceeds 20 MB.`);return blob;
  }finally{URL.revokeObjectURL(url);}
}
function saveBlob(blob:Blob,name:string){const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);}
type SelectedPhoto={id:string;file:File;previewUrl:string};
function workflowOf(batch:SkuBatch|null):SkuWorkflow{return(batch?.workflow as SkuWorkflow)||'excel_legacy';}
function asPhotoOnlyInput(job:SkuJob):PhotoOnlySkuInput|null{const input=job.input as Partial<PhotoOnlySkuInput>;return input&&typeof input.originalFileName==='string'?input as PhotoOnlySkuInput:null;}

export function SkuImagesClient({staff=false}:{staff?:boolean}={}){
  const [files,setFiles]=useState<SelectedPhoto[]>([]);
  const photoInput=useRef<HTMLInputElement>(null);
  const [brand,setBrand]=useState<{logo:unknown;halal:unknown}|null>(null);
  async function reloadBrand(){try{setBrand((await api('brand-assets')).assets);}catch(e){setError(e instanceof Error?e.message:'Cannot load Brand Assets.');}}
  const [theme,setTheme]=useState('');
  const [nameStickerText,setNameStickerText]=useState('From Alex');
  const [model,setModel]=useState<string>(SKU_MODELS[0]);
  const [quality,setQuality]=useState('high');
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const [running,setRunning]=useState(false);
  const [batch,setBatch]=useState<SkuBatch|null>(null);
  const [jobs,setJobs]=useState<SkuJob[]>([]);
  const stop=useRef(false);
  const inputClass='mt-2 w-full rounded-lg border border-stone-200 bg-white p-3 text-sm';
  const buttonClass='rounded-lg bg-rose-700 px-5 py-3 text-sm font-semibold text-white disabled:opacity-40';

  useEffect(()=>{void reloadBrand();const id=new URLSearchParams(window.location.search).get('task');if(id)void refresh(id).catch(e=>setError(e.message));},[]);
  useEffect(()=>{if(!model.startsWith('gpt-image-2.5') && ['max','xhigh'].includes(quality))setQuality('high');},[model,quality]);
  useEffect(()=>()=>{files.forEach(({previewUrl})=>URL.revokeObjectURL(previewUrl));},[files]);

  async function refresh(id:string){
    const data=await api(`batches/${id}`);
    setBatch(data.batch);setJobs(data.jobs);
    if(data.batch?.workflow==='photo_only'){
      setTheme(data.batch.theme || '');
      setNameStickerText(data.batch.name_sticker_text || 'From Alex');
    }
    return data as {batch:SkuBatch;jobs:SkuJob[]};
  }

  function addFiles(selected: File[]){
    setFiles(old=>{
      const next=[...old];
      for(const file of selected){
        next.push({id:crypto.randomUUID(),file,previewUrl:URL.createObjectURL(file)});
      }
      return next.slice(0,100);
    });
  }

  const normalizedStickerText=normalizeNameStickerText(nameStickerText);
  const trimmedTheme=theme.trim();
  const ready=files.length>0 && files.length<=100 && !!brand?.logo;
  const workflow=workflowOf(batch);
  const isPhotoOnlyBatch=workflow==='photo_only';
  const sourceCount=useMemo(()=>{
    if(isPhotoOnlyBatch)return batch?.source_count ?? jobs.length;
    return jobs.reduce((count,job)=>count + (job.variant==='with-sticker'?1:0),0) || jobs.length;
  },[batch?.source_count,isPhotoOnlyBatch,jobs]);

  async function createBatch(){
    if(!ready)return;
    setBusy(true);
    setError('');
    setMessage('Creating batch and uploading original images…');
    let createdBatchId:string|null=null;
    try{
      const data=await api('batches',{
        theme:trimmedTheme,
        nameStickerText:normalizedStickerText,
        model,
        quality,
        photos:files.map(({file})=>({fileName:file.name,contentType:file.type,size:file.size}))
      });
      createdBatchId=data.batchId;
      const storage=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,{auth:{persistSession:false,autoRefreshToken:false}});
      for(let i=0;i<data.uploads.length;i++){
        const upload=data.uploads[i];const original=files[i]?.file;
        if(!original)throw new Error('Missing upload.');
        const blob=await normalize(original);
        const {error:uploadError}=await storage.storage.from(SKU_BUCKET).uploadToSignedUrl(upload.path,upload.token,blob,{contentType:'image/png'});
        if(uploadError)throw new Error(`Upload failed for ${original.name}. The selected photos, theme and sticker text were kept so you can retry.`);
        setMessage(`Uploaded ${i+1}/${data.uploads.length}`);
      }
      await api(`batches/${data.batchId}`,{action:'ready'});
      await refresh(data.batchId);
      window.history.replaceState(null,'',`${window.location.pathname}?task=${data.batchId}`);
      setMessage('Uploads ready. Review the batch, then start paid generation.');
    }catch(e){
      setMessage('');
      const detail=e instanceof Error?e.message:'Batch creation failed.';
      setError(createdBatchId
        ? `${detail} A temporary batch may have been created (${createdBatchId}). Refresh progress or retry after expiry cleanup.`
        : detail);
    }finally{
      setBusy(false);
    }
  }

  async function runBatch(){
    if(!batch)return;const id=batch.id;setRunning(true);stop.current=false;setError('');
    try{
      while(!stop.current){
        const state=await refresh(id);if(!state.jobs.some(j=>j.status==='queued'))break;
        const response=await fetch('/api/admin/sku-images/process',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({batchId:id})});
        if(!response.ok){const data=await response.json();throw new Error(data.error || 'Generation failed.');}
        let result:any;
        if(response.headers.get('content-type')?.includes('ndjson')){
          const reader=response.body!.getReader();const decoder=new TextDecoder();let pending='';
          while(true){const {value,done}=await reader.read();if(done)break;pending+=decoder.decode(value,{stream:true});let newline;
            while((newline=pending.indexOf('\n'))>=0){const line=pending.slice(0,newline);pending=pending.slice(newline+1);if(line){const event=JSON.parse(line);if(event.sku)setMessage(`Generating ${event.sku}${event.variant?` / ${event.variant}`:''}…`);if(event.processed)result=event;}}
          }
          if(!result)throw new Error('Request ended without confirmation. Refresh status and review usage before retrying.');
        }else result=await response.json();
        await refresh(id);if(result.stop)throw new Error(result.error);if(result.done)break;
      }
      setMessage(stop.current?'Paused after the current image. Queued tasks remain available until expiry.':'Batch processing finished.');
    }catch(e){
      setMessage('');
      setError(e instanceof Error?e.message:'Generation interrupted.');
      await refresh(id).catch(()=>{});
    }finally{setRunning(false);}
  }

  async function downloadZip(){
    if(!batch)return;setBusy(true);setError('');setMessage('Preparing ZIP download…');
    try{
      const state=await refresh(batch.id);const JSZip=(await import('jszip')).default;const zip=new JSZip();
      for(const job of state.jobs){if(job.outputUrl){const response=await fetch(job.outputUrl);if(!response.ok)throw new Error('Download failed. Refresh and retry.');zip.file(`${job.sku}.png`,await response.arrayBuffer());}}
      zip.file('report.json',JSON.stringify({
        batch:{
          id:state.batch.id,
          name:state.batch.name,
          workflow:state.batch.workflow || 'excel_legacy',
          theme:state.batch.theme || null,
          nameStickerText:state.batch.name_sticker_text || null,
          model:state.batch.model,
          quality:state.batch.quality,
          sourceCount:state.batch.source_count ?? null,
          createdAt:state.batch.created_at,
          expiresAt:state.batch.expires_at ?? null,
        },
        jobs:state.jobs.map(({outputUrl,...j})=>j)
      },null,2));
      saveBlob(await zip.generateAsync({type:'blob'}),`hommly-${batch.id}.zip`);
      setMessage('ZIP download started.');
    }catch(e){
      setMessage('');
      setError(e instanceof Error?e.message:'Download failed.');
    }finally{setBusy(false);}
  }

  return <main className="min-h-screen bg-[#fdf8f3] px-5 py-8"><div className="mx-auto max-w-6xl">
    <header className="flex items-center justify-between"><Link href={staff?"/staff/sku-images":"/admin"} className="text-sm text-stone-600 hover:underline">{staff?"SKU Staff":"← Admin Portal"}</Link><AdminLogoutButton/></header>
    <h1 className="mt-8 text-3xl font-bold">SKU Image Generator</h1>
    <p className="mt-3 text-stone-600">Upload your product photos and generate professional, themed SKU images in batches. No Excel file required.</p>
    {error&&<div role="alert" className="mt-5 whitespace-pre-line rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div>}
    {message&&<p role="status" className="mt-4 text-sm text-emerald-800">{message}</p>}

    <section className="mt-5 flex flex-wrap items-center gap-4 rounded-xl border bg-white p-4 text-sm" aria-label="Brand Assets status">
      <strong>Brand Assets</strong><span>Logo: {brand?.logo?'Configured':'Not configured'}</span>
      {!staff&&<Link href="/admin/sku-images/brand-assets" className="underline">Manage Brand Assets</Link>}
      <button onClick={()=>void reloadBrand()} className="underline">Refresh assets</button>
    </section>
    {brand&&!brand.logo&&<p role="alert" className="mt-3 text-sm text-red-700">Official Hommly Logo missing. Ask an administrator to configure Brand Assets before creating a batch.</p>}

    <section className="mt-7 rounded-2xl border bg-white p-6">
      <div className="flex items-center justify-between"><h2 className="text-xl font-semibold">New batch</h2><span className="text-sm text-stone-500">{files.length} selected</span></div>
      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <label>Theme for this batch<input className={inputClass} value={theme} onChange={e=>setTheme(e.target.value)} maxLength={200} placeholder="e.g. Christmas, Farewell, Teacher's Day, Warm Neutral"/><span className="text-xs text-stone-500">The background and styling of all images in this batch will follow this theme.</span></label>
        <label>Name Sticker Text for This Batch<input className={inputClass} value={nameStickerText} onChange={e=>setNameStickerText(e.target.value)} maxLength={120} placeholder="e.g. From Alex"/><span className="text-xs text-stone-500">Enter the exact text printed on the name stickers in your uploaded photos. This helps identify the sticker location accurately.</span></label>
        <div className="grid grid-cols-2 gap-3"><label>Model<select className={inputClass} value={model} onChange={e=>setModel(e.target.value)}>{SKU_MODELS.map(m=><option key={m}>{m}</option>)}</select></label><label>Quality<select className={inputClass} value={quality} onChange={e=>setQuality(e.target.value)}>{(model.startsWith('gpt-image-2.5')?['low','medium','high','xhigh','max']:['low','medium','high']).map(q=><option key={q}>{q}</option>)}</select></label></div>
      </div>

      <div className="mt-6 rounded-2xl border border-dashed border-stone-300 bg-stone-50/70 p-5">
        <div className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-white bg-white px-6 py-10 text-center" onDragOver={(e)=>{e.preventDefault();}} onDrop={(e)=>{e.preventDefault();if(busy||running)return;addFiles(Array.from(e.dataTransfer.files).filter(f=>/^image\//i.test(f.type)||/\.(jpe?g|png|webp|heic|heif)$/i.test(f.name)));}} onClick={()=>!busy&&!running&&photoInput.current?.click()}>
          <Upload className="h-8 w-8 text-rose-500"/><p className="mt-3 text-sm font-medium text-stone-800">Drag and drop product photos here, or click to upload</p><p className="mt-1 text-xs text-stone-500">JPG, JPEG, PNG, WEBP, HEIC, HEIF. Maximum 100 photos.</p>
        </div>
        <input ref={photoInput} className="hidden" type="file" multiple accept=".jpg,.jpeg,.png,.webp,.heic,.heif" disabled={busy||running} onChange={e=>{const selected=Array.from(e.target.files||[]);addFiles(selected);if(photoInput.current)photoInput.current.value='';}}/>
        {files.length>0&&<>
          <div className="mt-4 flex flex-wrap items-center gap-3 text-sm text-stone-600"><span>{files.length} photos selected</span><button type="button" className="underline" disabled={busy||running} onClick={()=>photoInput.current?.click()}>Add more images</button><button type="button" className="underline text-rose-700" disabled={busy||running} onClick={()=>{files.forEach(({previewUrl})=>URL.revokeObjectURL(previewUrl));setFiles([]);if(photoInput.current)photoInput.current.value='';}}>Clear all images</button></div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{files.map(({id,file,previewUrl})=><div key={id} className="overflow-hidden rounded-xl border bg-white"><div className="aspect-square overflow-hidden bg-stone-100">{/^image\//i.test(file.type)?<img src={previewUrl} alt={file.name} className="h-full w-full object-cover"/>:<div className="flex h-full items-center justify-center text-stone-400"><ImagePlus className="h-8 w-8"/></div>}</div><div className="flex items-start justify-between gap-3 p-3 text-sm"><div className="min-w-0"><p className="truncate font-medium text-stone-800">{file.name}</p><p className="mt-1 text-xs text-stone-500">{(file.size/1024/1024).toFixed(1)} MB</p></div><button type="button" aria-label={`Remove ${file.name}`} className="rounded-md p-1 text-stone-500 hover:bg-stone-100 hover:text-rose-700" disabled={busy||running} onClick={()=>setFiles(old=>{const removed=old.find(item=>item.id===id);if(removed)URL.revokeObjectURL(removed.previewUrl);return old.filter(item=>item.id!==id);})}><X className="h-4 w-4"/></button></div></div>)}</div>
        </>}
      </div>

      <p className="mt-5 text-sm text-stone-500">{files.length} photos → {files.length} SKU images. Uploading does not call OpenAI. Maximum 100 photos per batch.</p>
      <button className={`${buttonClass} mt-4`} disabled={!ready||busy||running} onClick={()=>void createBatch()}>Create batch and upload photos</button>
    </section>

    <section className="mt-7 rounded-2xl border bg-white p-6">
      <h2 className="text-xl font-semibold">Current task</h2>
      <p className="mt-3 text-sm text-stone-600">Photos and results are temporary. Download within 24 hours. Daily cleanup removes expired files and task records; storage may retain them for up to 48 hours. Brand Assets remain saved.</p>
      {batch&&<>
        <p className="mt-5 text-sm">{batch.model} / {batch.quality} · {jobs.filter(j=>j.status==='succeeded').length}/{jobs.length} completed</p>
        <p className="mt-2 text-sm text-stone-500">Batch: {batch.name}</p>
        {isPhotoOnlyBatch&&<>
          <p className="mt-2 text-sm text-stone-500">Theme: {batch.theme || 'Warm Neutral'}</p>
          <p className="mt-2 text-sm text-stone-500">Name sticker text: {batch.name_sticker_text || 'From Alex'}</p>
        </>}
        <p className="mt-2 text-sm text-stone-500">Download deadline: {batch.expires_at?new Date(batch.expires_at).toLocaleString():"24 hours after creation"}.</p>
        <p className="mt-2 text-sm text-stone-500">Each queued image makes one paid OpenAI edit. Keep this page open while processing. Pause stops after the current image; temporary results remain available until the task expires. No automatic retries of timed-out paid requests.</p>
        <div className="mt-4 flex flex-wrap gap-3"><button className={buttonClass} disabled={running||busy||!batch.uploads_ready||!jobs.some(j=>j.status==='queued')} onClick={()=>void runBatch()}>{running?'Generating…':'Start / resume paid generation'}</button>{running&&<button className="rounded-lg border px-4 py-2" onClick={()=>{stop.current=true;setMessage('Stopping after the current image…');}}>Pause after current image</button>}<button className="rounded-lg border px-4 py-2" disabled={busy||running} onClick={()=>void refresh(batch.id).catch(e=>setError(e.message))}>Refresh progress</button><button className="rounded-lg border px-4 py-2" disabled={busy||running||!jobs.some(j=>j.outputUrl)} onClick={()=>void downloadZip()}>Download ZIP + report</button></div>
        <div className="mt-6 overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr><th className="p-2">{isPhotoOnlyBatch?'Photo / job':'SKU / variant'}</th><th className="p-2">Status</th><th className="p-2">Detail</th></tr></thead><tbody>{jobs.map(j=>{const input=asPhotoOnlyInput(j);return <tr key={j.id} className="border-t"><td className="p-2">{isPhotoOnlyBatch?<><span className="font-medium">{input?.originalFileName || j.sku}</span><br/><span className="text-xs text-stone-500">{j.sku}</span></>:<>{j.sku}<br/>{j.variant}</>}</td><td className="p-2">{j.status}</td><td className="p-2">{j.error}{(['failed','needs_review'].includes(j.status)||(j.status==='running'&&j.started_at&&Date.now()-Date.parse(j.started_at)>600000))&&<button className="ml-3 underline" disabled={running||busy} onClick={()=>{if(window.confirm('Retry may create another API charge. Check OpenAI usage first if the earlier request timed out. Retry this image?'))void api(`batches/${batch.id}`,{action:'retry',jobId:j.id}).then(()=>refresh(batch.id)).catch(e=>setError(e.message));}}>Queue explicit retry</button>}</td></tr>;})}</tbody></table></div>
        <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{jobs.filter(j=>j.outputUrl).map(j=>{const input=asPhotoOnlyInput(j);return <figure key={j.id} className="overflow-hidden rounded-xl border"><img src={j.outputUrl} alt={`${j.sku} ${j.variant}`} className="aspect-square w-full object-contain"/><figcaption className="p-3 text-sm">{isPhotoOnlyBatch?(input?.originalFileName || j.sku):`${j.sku} · ${j.variant}`}<button className="ml-3 underline" disabled={busy} onClick={()=>{void fetch(j.outputUrl!).then(r=>{if(!r.ok)throw new Error();return r.blob();}).then(b=>saveBlob(b,`${j.sku}.png`)).catch(()=>setError('Refresh progress and retry download.'));}}>Download</button></figcaption></figure>;})}</div>
        {isPhotoOnlyBatch&&<p className="mt-5 text-sm text-stone-500">{sourceCount} photos → {jobs.length} SKU images.</p>}
      </>}
    </section>
  </div></main>;
}
