// Shared browser/worker limits. Keep SQL bucket and queue checks in sync.
export const INBOX_MEDIA_BUCKET='support-inbox-media';
export const INBOX_MEDIA_ACCEPT='image/jpeg,image/png,video/mp4,.jpg,.jpeg,.png,.mp4';
export const INBOX_MEDIA_CAPTION_LIMIT=1024;
export type InboxMediaMime='image/jpeg'|'image/png'|'video/mp4';
export type InboxMediaFormat={kind:'photo'|'video';mime:InboxMediaMime;extension:'jpg'|'png'|'mp4'};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MB=1024*1024;
const formats:Record<InboxMediaMime,InboxMediaFormat>={
 'image/jpeg':{kind:'photo',mime:'image/jpeg',extension:'jpg'},
 'image/png':{kind:'photo',mime:'image/png',extension:'png'},
 'video/mp4':{kind:'video',mime:'video/mp4',extension:'mp4'},
};
export function inboxMediaFormat(mime:string):InboxMediaFormat|undefined{
 return Object.prototype.hasOwnProperty.call(formats,mime)?formats[mime as InboxMediaMime]:undefined;
}
function fromName(name:string):InboxMediaMime|undefined{
 if(/\.jpe?g$/i.test(name))return 'image/jpeg';
 if(/\.png$/i.test(name))return 'image/png';
 if(/\.mp4$/i.test(name))return 'video/mp4';
}
export function cleanMediaName(name:string){return Array.from(name.replace(/[\/\\\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,'_').trim()).slice(0,120).join('')||'Attachment';}
export function inboxMediaPath(businessId:string,conversationId:string,userId:string,requestId:string,extension:InboxMediaFormat['extension']){
 if(![businessId,conversationId,userId,requestId].every(x=>uuid.test(x))||!['jpg','png','mp4'].includes(extension))throw Error('Invalid attachment path.');
 return [businessId.toLowerCase(),conversationId.toLowerCase(),userId.toLowerCase(),requestId.toLowerCase()+'.'+extension].join('/');
}
export function isDuplicateMediaUpload(error:unknown){
 if(!error||typeof error!=='object')return false;
 const value=error as Record<string,unknown>;
 return String(value.statusCode??value.status)==='409'||['Duplicate','ResourceAlreadyExists','KeyAlreadyExists'].includes(String(value.error??value.code));
}
export async function validateInboxMediaBlob(blob:Blob,mime:string):Promise<InboxMediaFormat>{
 const format=inboxMediaFormat(mime);
 if(!format)throw Error('Choose a JPG, PNG or MP4 file.');
 const limit=format.kind==='photo'?5:20;
 if(blob.size<=0||blob.size>limit*MB)throw Error(`${format.kind==='photo'?'Photo':'Video'} must be under ${limit} MB.`);
 const head=new Uint8Array(await blob.slice(0,64).arrayBuffer());
 const ascii=(from:number,to:number)=>String.fromCharCode(...head.slice(from,to));
 const matched=mime==='image/jpeg'?head[0]===255&&head[1]===216&&head[2]===255:
  mime==='image/png'?[137,80,78,71,13,10,26,10].every((v,i)=>head[i]===v):
  ascii(4,8)==='ftyp'&&/^(isom|iso[2-9]|mp4[12]|avc1|M4V |MSNV|dash|cmfc|cmfs)$/.test(ascii(8,12));
 if(!matched)throw Error('The file contents do not match a supported photo or MP4 video.');
 return format;
}
export async function inspectInboxMedia(file:File){
 const named=fromName(file.name);
 const mime=file.type||named;
 if(!named||named!==mime)throw Error('Choose a JPG, PNG or MP4 file.');
 return validateInboxMediaBlob(file,mime);
}
