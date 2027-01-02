import {ATTACHMENT_FRAME_LIMIT,ATTACHMENT_IMAGE_LIMIT,ATTACHMENT_NATIVE_VIDEO_LIMIT,ATTACHMENT_PDF_LIMIT,ATTACHMENT_TEXT_LIMIT,ATTACHMENT_VIDEO_LIMIT,type Attachment,type ImageMime} from './copilot-attachments';
const readBase64=(blob:Blob)=>new Promise<string>((resolve,reject)=>{
 const r=new FileReader();
 const timer=setTimeout(()=>{try{r.abort();}catch{/* already completed */}reject(Error('File reading timed out. Try selecting the file again.'));},10000);
 r.onerror=()=>{clearTimeout(timer);reject(Error('Could not read the file.'));};
 r.onabort=()=>{clearTimeout(timer);reject(Error('File reading cancelled.'));};
 r.onload=()=>{clearTimeout(timer);const value=String(r.result??'');const comma=value.indexOf(',');if(comma<0)reject(Error('Could not read file.'));else resolve(value.slice(comma+1));};
 r.readAsDataURL(blob);
});
function eventReady(el:HTMLMediaElement,event:string,timeout=8000){
 return new Promise<void>((resolve,reject)=>{
  const cleanup=()=>{clearTimeout(timer);el.removeEventListener(event,ok);el.removeEventListener('error',fail)};
  const ok=()=>{cleanup();resolve()};const fail=()=>{cleanup();reject(Error('Cannot decode this video in your browser. Try an MP4 or WebM video.'))};
  const timer=setTimeout(fail,timeout);
  el.addEventListener(event,ok,{once:true});el.addEventListener('error',fail,{once:true});
 });
}
async function videoFrames(file:File){
 const url=URL.createObjectURL(file),v=document.createElement('video');
 v.muted=true;v.playsInline=true;v.preload='auto';
 v.setAttribute('aria-hidden','true');v.style.cssText='position:fixed;left:-2px;top:-2px;width:1px;height:1px;opacity:0;pointer-events:none';
 document.body.appendChild(v);
 try{
  const ready=eventReady(v,'loadeddata');v.src=url;v.load();await ready;
  if(!Number.isFinite(v.duration)||v.duration<=0||v.duration>7200||!v.videoWidth||!v.videoHeight)throw Error('Video has invalid duration or dimensions.');
  const canvas=document.createElement('canvas');const ratio=Math.min(1,720/Math.max(v.videoWidth,v.videoHeight));
  canvas.width=Math.max(1,Math.round(v.videoWidth*ratio));canvas.height=Math.max(1,Math.round(v.videoHeight*ratio));
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('Video previews unavailable.');
  const frames:{data:string;at:number}[]=[];
  for(const fraction of [.1,.35,.6,.85]){
   const at=v.duration*fraction;
   if(Math.abs(v.currentTime-at)>.0001){const seek=eventReady(v,'seeked',5000);v.currentTime=at;await seek;}
   ctx.drawImage(v,0,0,canvas.width,canvas.height);
   let data=canvas.toDataURL('image/jpeg',.72).split(',')[1];
   if(data.length>ATTACHMENT_FRAME_LIMIT*4/3)data=canvas.toDataURL('image/jpeg',.45).split(',')[1];
   if(!data||data.length>ATTACHMENT_FRAME_LIMIT*4/3)throw Error('Video preview is too large.');
   frames.push({data,at});
  }
  return frames;
 }finally{v.pause();v.removeAttribute('src');v.load();v.remove();URL.revokeObjectURL(url);}
}
async function resizeImage(file:File){
 const url=URL.createObjectURL(file);
 try{
  const img=new Image();img.src=url;
  await img.decode();
  const ratio=Math.min(1,1600/Math.max(img.naturalWidth,img.naturalHeight));
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(img.naturalWidth*ratio));canvas.height=Math.max(1,Math.round(img.naturalHeight*ratio));
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('Image preview unavailable.');
  ctx.fillStyle='#ffffff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
  let data=canvas.toDataURL('image/jpeg',.8).split(',')[1];
  if(data.length>ATTACHMENT_IMAGE_LIMIT*4/3)data=canvas.toDataURL('image/jpeg',.55).split(',')[1];
  if(!data||data.length>ATTACHMENT_IMAGE_LIMIT*4/3)throw Error('Image too large. Resize before attaching.');
  return data;
 }finally{URL.revokeObjectURL(url)}
}
export async function prepareCopilotAttachment(file:File):Promise<Attachment>{
 if(!file.size)throw Error('The chosen file is empty.');
 const name=file.name.replace(/[\/\\\x00-\x1f\x7f]/g,'_').slice(0,160);
 const ext=file.name.split('.').pop()?.toLowerCase();
 const imageMime=({'jpg':'image/jpeg','jpeg':'image/jpeg','png':'image/png','webp':'image/webp'} as Record<string,ImageMime>)[ext??''];
 if(imageMime){
  if(file.size>10_000_000)throw Error('Image must be 10 MB or smaller.');
  if(file.size<=ATTACHMENT_IMAGE_LIMIT)return {kind:'image',name,mime:imageMime,data:await readBase64(file)};
  return {kind:'image',name,mime:'image/jpeg',data:await resizeImage(file)};
 }
 if(ext==='pdf'){
  if(file.size>ATTACHMENT_PDF_LIMIT)throw Error('PDF must be 2 MB or smaller.');
  return {kind:'pdf',name,mime:'application/pdf',data:await readBase64(file)};
 }
 if(ext==='csv'||ext==='txt'){
  if(file.size>ATTACHMENT_TEXT_LIMIT)throw Error('Text and CSV files must be 50 KB or smaller.');
  return {kind:'text',name,mime:ext==='csv'?'text/csv':'text/plain',data:await readBase64(file)};
 }
 if(ext==='mp4'||ext==='webm'){
  if(file.size>ATTACHMENT_VIDEO_LIMIT)throw Error('Video must be 20 MB or smaller.');
  const frames=await videoFrames(file);
  return {kind:'video',name,mime:ext==='mp4'?'video/mp4':'video/webm',...(file.size<=ATTACHMENT_NATIVE_VIDEO_LIMIT?{data:await readBase64(file)}:{}),frames};
 }
 throw Error('Unsupported file. Use JPG, PNG, WebP, MP4, WebM, PDF, TXT or CSV.');
}
