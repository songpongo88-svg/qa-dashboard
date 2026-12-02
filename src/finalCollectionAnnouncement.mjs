export const FINAL_COLLECTION_GAME="/games/final-collection/index.html";
export const FINAL_COLLECTION_JOIN_EVENT="qa:final-collection-join";
export const FINAL_COLLECTION_START=Date.parse("2026-12-15T00:00:00+07:00");
export const FINAL_COLLECTION_END=Date.parse("2026-12-31T00:00:00+07:00");
export const finalCollectionAnnouncementActive=(now=Date.now())=>Number(now)>=FINAL_COLLECTION_START&&Number(now)<FINAL_COLLECTION_END;
const userKey=u=>String(u||"").trim().toLowerCase();
const key=(kind,u)=>"qa:final-collection-2026:"+kind+":"+userKey(u);
const valid=(u,s)=>Boolean(userKey(u)&&s);
let memory=new Map();
export function announcementDismissed(u,s,storage){
 if(!valid(u,s))return true;
 try{return storage?.getItem(key("dismissed",u))===s||memory.get(key("dismissed",u))===s}catch{return memory.get(key("dismissed",u))===s}
}
export function dismissAnnouncement(u,s,storage){
 if(!valid(u,s))return;
 memory.set(key("dismissed",u),s);
 try{storage?.setItem(key("dismissed",u),s)}catch{}
}
export function rememberFinalCollectionJoin(u,s,storage){
 if(!valid(u,s))return false;
 memory.set(key("join",u),s);
 try{storage?.setItem(key("join",u),s)}catch{}
 return true;
}
export function takeFinalCollectionJoin(u,s,storage,now=Date.now()){
 if(!valid(u,s))return false;
 const k=key("join",u);let stored;
 try{stored=storage?.getItem(k)}catch{}
 const match=stored===s||memory.get(k)===s;
 if(match){memory.delete(k);try{storage?.removeItem(k)}catch{}}
 return match&&finalCollectionAnnouncementActive(now);
}
