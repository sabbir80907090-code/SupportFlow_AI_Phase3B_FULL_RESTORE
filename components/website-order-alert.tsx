'use client';

import {useEffect,useRef,useState} from 'react';
import {getSupabase} from '@/lib/supabase';

type Snapshot={businessId:string;count:number;latestId:string};
export function useWebsiteOrderAlerts(businessId:string,enabled:boolean,onChange:()=>void){
 const [snapshot,setSnapshot]=useState<Snapshot|null>(null);
 const onChangeRef=useRef(onChange);onChangeRef.current=onChange;
 useEffect(()=>{
  setSnapshot(null);
  if(!businessId||!enabled)return;
  let live=true,inFlight=false,previousKey:string|null=null;
  async function check(){
   if(!live||inFlight||document.visibilityState!=='visible')return;
   const db=getSupabase();if(!db)return;
   inFlight=true;
   try{
    // The notification only requests the pending count and latest ID. Full
    // customer/order details are fetched by the existing Orders page on demand.
    const {data,count,error}=await db.from('orders').select('id',{count:'exact'})
      .eq('business_id',businessId).eq('status','pending').eq('source_channel','website')
      .not('website_connection_id','is',null).order('created_at',{ascending:false}).limit(1);
    if(!live)return;
    if(error||count===null){setSnapshot(null);return;}
    const latestId=data?.[0]?.id??'';
    const key=String(count)+':'+latestId;
    const changed=previousKey!==null&&previousKey!==key;
    previousKey=key;setSnapshot({businessId,count,latestId});
    if(changed)onChangeRef.current();
   }catch{if(live)setSnapshot(null);}
   finally{inFlight=false;}
  }
  void check();
  const timer=setInterval(()=>void check(),15000);
  const visible=()=>{if(document.visibilityState==='visible')void check()};
  document.addEventListener('visibilitychange',visible);
  return()=>{live=false;clearInterval(timer);document.removeEventListener('visibilitychange',visible)};
 },[businessId,enabled]);
 return enabled&&snapshot?.businessId===businessId?snapshot.count:0;
}
