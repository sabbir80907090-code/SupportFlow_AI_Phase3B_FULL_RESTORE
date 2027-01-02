import type {SupabaseClient} from '@supabase/supabase-js';

/** Presentation only: user-editable Auth metadata must never determine permissions. */
export function validateAccountName(value:unknown):string|null{
 if(typeof value!=='string'||/[\p{Cc}\p{Zl}\p{Zp}]/u.test(value))return null;
 const name=value.trim();
 return name&&name.length<=120?name:null;
}
export function accountName(metadata:Record<string,unknown>|null|undefined):string{
 return validateAccountName(metadata?.full_name)??validateAccountName(metadata?.name)??'';
}
type Auth=Pick<SupabaseClient['auth'],'getUser'|'updateUser'>;
export async function saveOwnAccountName(auth:Auth,userId:string,value:unknown):Promise<boolean>{
 const name=validateAccountName(value);
 if(!name)return false;
 const {data:{user},error}=await auth.getUser();
 if(error||user?.id!==userId)return false;
 const updated=await auth.updateUser({data:{full_name:name}});
 return !updated.error&&updated.data.user?.id===userId&&accountName(updated.data.user.user_metadata)===name;
}
