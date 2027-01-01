import {NextRequest,NextResponse} from 'next/server';
import {createClient} from '@supabase/supabase-js';
import {changeOwnPassword,validateAccountPassword} from '@/lib/account-password';

export const runtime='nodejs';
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function POST(req:NextRequest){
 const bearer=req.headers.get('authorization')??'';
 if(!bearer.startsWith('Bearer ')||!bearer.slice(7).trim())return reply({error:'Sign in again to change your password.'},401);
 let body:unknown;try{body=await req.json()}catch{return reply({error:'Invalid request.'},400)}
 if(!body||typeof body!=='object'||Array.isArray(body))return reply({error:'Invalid request.'},400);
 const {currentPassword,newPassword}=body as Record<string,unknown>;
 const invalid=validateAccountPassword(currentPassword,newPassword);
 if(invalid)return reply({error:invalid},400);
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
 if(!url||!key)return reply({error:'Account service is unavailable.'},503);
 // The submitted password and authenticated account stay inside Auth; no database,
 // admin key, workspace member ID, email override or log output is involved.
 const verifier=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
 const result=await changeOwnPassword(verifier.auth,bearer.slice(7),currentPassword as string,newPassword as string);
 switch(result){
  case 'ok':return reply({updated:true});
  case 'unauthorized':return reply({error:'Sign in again to change your password.'},401);
  case 'incorrect_password':return reply({error:'Your current password is incorrect. Password not changed.'},403);
  case 'weak_password':return reply({error:'Choose a stronger new password.'},400);
  case 'same_password':return reply({error:'Choose a different password.'},400);
  case 'insufficient_aal':return reply({error:'This account requires additional authentication. Password not changed.'},403);
  default:return reply({error:'Could not verify the password change. Sign in again before retrying.'},503);
 }
}
