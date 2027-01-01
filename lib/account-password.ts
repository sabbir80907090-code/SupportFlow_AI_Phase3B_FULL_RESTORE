import type {SupabaseClient} from '@supabase/supabase-js';

export function validateAccountPassword(current:unknown,next:unknown):string|null{
 if(typeof current!=='string'||!current||current.length>1024)return 'Enter your current password.';
 if(typeof next!=='string'||next.length<8||new TextEncoder().encode(next).length>72)return 'Use a new password of at least 8 characters and at most 72 UTF-8 bytes.';
 if(current===next)return 'Choose a different password.';
 return null;
}
type Auth=Pick<SupabaseClient['auth'],'getUser'|'signInWithPassword'|'updateUser'|'signOut'>;
type Result='ok'|'unauthorized'|'incorrect_password'|'weak_password'|'same_password'|'insufficient_aal'|'unavailable';
/** Uses an isolated nonpersistent Auth client, never an admin/service-role client.
 * The fresh password login is required even when the project's optional
 * require-current-password flag is disabled. Only the bearer identity is accepted.
 */
export async function changeOwnPassword(auth:Auth,token:string,current:string,next:string):Promise<Result>{
 if(validateAccountPassword(current,next))return 'weak_password';
 let temporarySession=false;
 try{
  const {data:{user},error}=await auth.getUser(token);
  if(error||!user?.email||user.is_anonymous||user.is_sso_user)return 'unauthorized';
  const {data:verified,error:verifyError}=await auth.signInWithPassword({email:user.email,password:current});
  temporarySession=Boolean(verified.session);
  if(verifyError||!verified.session||verified.user?.id!==user.id){
   return verifyError&&verifyError.code!=='invalid_credentials'?'unavailable':'incorrect_password';
  }
  const updated=await auth.updateUser({current_password:current,password:next});
  if(updated.error){
   const code=updated.error.code;
   if(code==='current_password_mismatch'||code==='invalid_credentials')return 'incorrect_password';
   if(code==='weak_password')return 'weak_password';
   if(code==='same_password')return 'same_password';
   if(code==='insufficient_aal')return 'insufficient_aal';
   return 'unavailable';
  }
  return updated.data.user?.id===user.id?'ok':'unavailable';
 }catch{return 'unavailable'}
 finally{if(temporarySession)try{await auth.signOut({scope:'local'});}catch{/* No persistent verifier credentials. */}}
}
