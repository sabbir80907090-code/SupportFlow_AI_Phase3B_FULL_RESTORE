import {AlertCircle} from 'lucide-react';

/** Keep operation failures in the active form, not on the page behind it. */
export function ForegroundFormError({error}:{error?:string}){
 if(!error)return null;
 return <div role="alert" aria-atomic="true" className="flex max-h-[25dvh] shrink-0 items-start gap-2 overflow-y-auto overscroll-contain border-t border-rose-300 bg-rose-50 px-4 py-3 text-sm leading-5 text-rose-800 dark:border-rose-700 dark:bg-rose-950 dark:text-rose-200 sm:px-6">
  <AlertCircle size={20} className="mt-0.5 shrink-0" aria-hidden="true"/>
  <div className="min-w-0 flex-1 break-words"><p className="font-semibold">Could not complete the request</p><p className="mt-0.5 whitespace-pre-wrap break-words">{error}</p></div>
 </div>;
}
