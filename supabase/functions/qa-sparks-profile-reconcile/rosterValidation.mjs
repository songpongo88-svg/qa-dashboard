// Validate the entire Firestore roster and quarantine ambiguous identities.
// Never select a winner from a duplicate username/email group.
const validStr=(v,max=250)=>typeof v==="string"&&v.length<=max&&!/[\u0000-\u001f\u007f]/u.test(v);
const key=v=>v.trim().toLowerCase();
const emailOk=v=>!v||/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
export function validateRoster(input) {
  if(!Array.isArray(input)||input.length<25||input.length>120)throw Error("invalid source count");
  const paths=new Set(),users=new Map(),emails=new Map();
  let identities=0;
  for(const v of input){
    const p=v?.profile;
    if(!v||typeof v!=="object"||!validStr(v.document_path,160)||!/^qa_user_profiles\/[^/]{1,150}$/.test(v.document_path)||
      paths.has(v.document_path)||!validStr(v.original_firestore_update_time,80)||
      !Number.isFinite(Date.parse(v.original_firestore_update_time)))
      throw Error("invalid source path or timestamp");
    paths.add(v.document_path);
    if(v.preferenceOnly===true){
      if(p!==null)throw Error("invalid preference document");
      continue;
    }
    if(!p||typeof p!=="object"||v.preferenceOnly!==undefined)throw Error("invalid profile");
    if(!validStr(p.username,100)||!p.username.trim()||!validStr(p.displayName)||!validStr(p.email)||
      !validStr(p.role,100)||!p.role.trim()||!["Active","Suspended"].includes(p.status)||
      !validStr(p.suspendEffectiveDate,70)||!validStr(p.suspendEndDate,70)||
      typeof p.suspendAutoReactivate!=="boolean")throw Error("invalid profile");
    identities++;
    const u=key(p.username),e=key(p.email);
    users.set(u,(users.get(u)||0)+1);
    if(e)emails.set(e,(emails.get(e)||0)+1);
  }
  if(identities<25)throw Error("invalid identity count");
  const blockedPaths=[];
  const profiles=input.map(v=>{
    if(v.preferenceOnly===true){
      // Identity RPCs count even unreviewed rows. Retain this path for source
      // completeness, with no login identifiers and no privileges.
      blockedPaths.push(v.document_path);
      return {document_path:v.document_path,original_firestore_update_time:v.original_firestore_update_time,
        profile:{username:"",displayName:"",email:"",role:"Unverified",status:"Suspended",
          suspendEffectiveDate:"",suspendEndDate:"",suspendAutoReactivate:false}};
    }
    const p=v.profile,u=key(p.username),e=key(p.email);
    const blocked=users.get(u)>1||Boolean(e&&(emails.get(e)>1||!emailOk(e)))||key(p.role)==="unverified";
    // Only the whitelisted roster fields enter the isolated identity table.
    if(blocked)blockedPaths.push(v.document_path);
    return {document_path:v.document_path,original_firestore_update_time:v.original_firestore_update_time,profile:{
      username:p.username,displayName:p.displayName,email:p.email,role:blocked?"Unverified":p.role,
      status:blocked?"Suspended":p.status,suspendEffectiveDate:p.suspendEffectiveDate,
      suspendEndDate:p.suspendEndDate,suspendAutoReactivate:blocked?false:p.suspendAutoReactivate
    }};
  });
  return {profiles,blockedPaths};
}
