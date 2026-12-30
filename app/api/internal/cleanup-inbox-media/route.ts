import {NextRequest,NextResponse} from 'next/server';
import {timingSafeEqual} from 'node:crypto';
import {adminDb} from '@/lib/telegram-server';
import {INBOX_MEDIA_BUCKET} from '@/lib/inbox-media';

export const runtime='nodejs';
export const maxDuration=60;
export async function GET(req:NextRequest){
 const secret=process.env.CRON_SECRET??'',actual=Buffer.from(req.headers.get('authorization')??''),expected=Buffer.from('Bearer '+secret);
 if(secret.length<24||actual.length!==expected.length||!timingSafeEqual(actual,expected))return NextResponse.json({error:'Unauthorized'},{status:401});
 // Cleanup must still run if new sends or AI generation have been disabled.
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key)return NextResponse.json({error:'Cleanup not configured'},{status:503});
 const db=adminDb(url,key);
 const {data,error}=await db.rpc('list_support_media_cleanup');
 if(error)return NextResponse.json({error:'Cleanup lookup unavailable'},{status:503});
 const paths:(string[])=(data??[]).map((row:{object_name:string})=>row.object_name).filter((path:unknown):path is string=>typeof path==='string'&&path.length<200);
 if(!paths.length)return NextResponse.json({removed:0});
 const {error:removeError,data:removed}=await db.storage.from(INBOX_MEDIA_BUCKET).remove(paths);
 if(removeError)return NextResponse.json({error:'Storage cleanup could not be confirmed'},{status:503});
 return NextResponse.json({removed:removed?.length??0},{headers:{'Cache-Control':'no-store'}});
}
