// Validate the entire Firestore roster and quarantine ambiguous identities.
// Never select a winner from a duplicate username/email group.
const validStr=(v,max=250)=>typeof v==="string"&&v.length<=max&&!/[\u0000-\u001f\u007f]/u.test(v);
const key=v=>v.trim().toLowerCase();
const emailOk=v=>!v||/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
export function validateRoster(input) {
  if(!Array.isArray(input)||input.length<25||input.length>120)throw Error("invalid source count");
  const paths=new Set(),users=new Map(),emails=new Map();
  for(const v of input){
    const p=v?.profile;
    if(!v||typeof v!=="object"||!validStr(v.document_path,160)||!/^qa_user_profiles\/[^/]{1,150}$/.test(v.document_path)||
      paths.has(v.document_path)||!validStr(v.original_firestore_update_time,80)||
      !Number.isFinite(Date.parse(v.original_firestore_update_time))||!p||typeof p!=="object")
      throw Error("invalid source path or timestamp");
    if(!validStr(p.username,100)||!p.username.trim()||!validStr(p.displayName)||!validStr(p.email)||
      !validStr(p.role,100)||!p.role.trim()||!["Active","Suspended"].includes(p.status)||
      !validStr(p.suspendEffectiveDate,70)||!validStr(p.suspendEndDate,70)||
      typeof p.suspendAutoReactivate!=="boolean")throw Error("invalid profile");
    paths.add(v.document_path);
    if(v.metadataOnly!==undefined && typeof v.metadataOnly!=="boolean")throw Error("invalid metadata marker");
    if(v.metadataOnly===true){
      // Trusted source adapter marks a sidecar only after a positive theme
      // field and complete absence of identity fields. Recheck the projection.
      if(p.username!==decodeURIComponent(v.document_path.split("/").pop())||
        p.displayName!==p.username||p.email||p.role!=="Unverified"||p.status!=="Suspended"||
        p.suspendEffectiveDate||p.suspendEndDate||p.suspendAutoReactivate)
        throw Error("invalid metadata-only row");
      continue;
    }
    const u=key(p.username),e=key(p.email);
    users.set(u,(users.get(u)||0)+1);
    if(e)emails.set(e,(emails.get(e)||0)+1);
  }
  // Keep all source paths for completeness, but a theme record cannot fill
  // a missing slot in the minimum employee roster.
  if(input.filter(row=>!row.metadataOnly).length<25)throw Error("invalid identity count");
  const blockedPaths=[];
  const profiles=input.map(v=>{
    const p=v.profile,u=key(p.username),e=key(p.email);
    if(v.metadataOnly===true){
      blockedPaths.push(v.document_path);
      // Retain the document path and original timestamp for audit/completeness,
      // but do not represent a theme-only sidecar as an employee identity.
      return {document_path:v.document_path,original_firestore_update_time:v.original_firestore_update_time,
        profile:{username:null,sourceUsername:p.username,metadataOnly:true,displayName:p.displayName,
          email:"",role:"Unverified",status:"Suspended",suspendEffectiveDate:"",
          suspendEndDate:"",suspendAutoReactivate:false}};
    }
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
