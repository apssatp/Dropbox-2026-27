export const ORIGINAL = ['District Name','District Code','Block Name','Block Code','Last School Name','Last UDISE Code','School Management','School Category','Student PEN','Student State Code','Student Name','Gender','Social Category','Mobile No.','Aadhaar No.','Mother Name','Father Name','Student Status','Student Sub Status','Remarks','Last Class','Eligible Class to Import','Academic Year','APAAR Generated','Management Category'];
export const TRACKING = ['Tracking Status','Corrected Student Status','Corrected Student Sub Status','Corrected Remarks','Present State','Present District','Present Mandal','Present School Name','Present School UDISE Code','Present Class','Date of Admission','Reason for Drop Box','Action Taken','Follow-up Required','Next Follow-up Date','Student Tracking Date','Updated By','Updated By Designation','Last Updated Date & Time','MEO Verification Status','MEO Verification Remarks','MEO Verification Date'];
export const STATUS = ['Not Started','In Progress','Admitted','Migrated','Not Traceable','Other'];
export const ROLES = ['admin','meo','school','viewer'];
export class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
export function requireThat(value, status, message) { if (!value) throw new HttpError(status, message); }
export const clean = value => String(value ?? '').trim();
export function col(index) { let s=''; for (let n=index+1;n;n=Math.floor((n-1)/26)) s=String.fromCharCode(65+(n-1)%26)+s; return s; }
export function headerMap(headers) {
  const map = new Map();
  headers.forEach((header,index) => { const h=clean(header); if(h) { requireThat(!map.has(h),409,`Duplicate header: ${h}`); map.set(h,index); } });
  return map;
}
export function migrationPlan(headers, columnCount=25) {
  const map=headerMap(headers);
  ORIGINAL.forEach((h,i)=>requireThat(clean(headers[i])===h,409,`Original column ${col(i)} must be ${h}. No changes applied.`));
  const changes=[];
  TRACKING.forEach((h,i)=>{
    const at=25+i;
    requireThat(!map.has(h)||map.get(h)===at,409,`${h} is in an unexpected column. Manual review required.`);
    requireThat(!clean(headers[at])||clean(headers[at])===h,409,`Column ${col(at)} already contains another header. No changes applied.`);
    if(!map.has(h)) changes.push({column:col(at),index:at,header:h});
  });
  return {changes,addColumns:Math.max(0,47-columnCount),preserved:'A:Y',range:'Z:AU'};
}
export function parseRecords(values) {
  requireThat(values.length>0,409,'Master has no header row.');
  const map=headerMap(values[0]);
  ORIGINAL.forEach(h=>requireThat(map.has(h),409,`Missing reference header: ${h}`));
  const records=[]; const counts=new Map(); let missing=0;
  for(let i=1;i<values.length;i++) {
    const row=values[i];
    if(!ORIGINAL.some(h=>clean(row[map.get(h)]))) continue;
    const data=Object.fromEntries([...map].map(([h,j])=>[h,String(row[j]??'')]));
    const pen=clean(data['Student PEN']);
    if(pen) counts.set(pen,(counts.get(pen)||0)+1); else missing++;
    records.push({row:i+1,pen,data});
  }
  for(const r of records) r.identityIssue=!r.pen?'Missing PEN':counts.get(r.pen)>1?'Duplicate PEN':'';
  return {records,map,quality:{populated:records.length,missingPEN:missing,duplicatePENValues:[...counts.values()].filter(n=>n>1).length,duplicateRecords:records.filter(r=>r.pen&&counts.get(r.pen)>1).length}};
}
export const SNAPSHOT_FIELDS=['Student PEN','Student State Code','Student Name','Block Name','Block Code','Last School Name','Last UDISE Code','Last Class','Tracking Status','MEO Verification Status','Follow-up Required','Next Follow-up Date'];
export function parseSnapshot(headers,columns) {
  const map=headerMap(headers);ORIGINAL.forEach(h=>requireThat(map.has(h),409,`Missing reference header: ${h}`));
  const records=[],counts=new Map();let missing=0;
  const length=Math.max(0,...Object.values(columns).map(rows=>rows.length));
  for(let i=0;i<length;i++) {
    const data=Object.fromEntries(SNAPSHOT_FIELDS.map(h=>[h,String(columns[h]?.[i]?.[0]??'')]));
    if(!['Student PEN','Student Name','Student State Code'].some(h=>clean(data[h])))continue;
    const pen=clean(data['Student PEN']);if(pen)counts.set(pen,(counts.get(pen)||0)+1);else missing++;
    records.push({row:i+2,pen,data});
  }
  for(const r of records)r.identityIssue=!r.pen?'Missing PEN':counts.get(r.pen)>1?'Duplicate PEN':'';
  return {records,map,quality:{populated:records.length,missingPEN:missing,duplicatePENValues:[...counts.values()].filter(n=>n>1).length,duplicateRecords:records.filter(r=>r.pen&&counts.get(r.pen)>1).length}};
}
export function inScope(user,record) {
  if(user.role==='admin') return true;
  const d=record.data;
  if(user.role==='school') return user.schoolCodes.includes(clean(d['Last UDISE Code']));
  return user.blockCodes.includes(clean(d['Block Code']));
}
export function validateUser(input) {
  requireThat(input&&typeof input==='object',400,'User is required.');
  const email=clean(input.email).toLowerCase();
  requireThat(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),400,'Valid email required.');
  requireThat(ROLES.includes(input.role),400,'Invalid role.');
  const codes = key => { requireThat(Array.isArray(input[key])&&input[key].length<=200,400,`Invalid ${key}.`); return [...new Set(input[key].map(clean))].filter(Boolean); };
  const blockCodes=codes('blockCodes'),schoolCodes=codes('schoolCodes');
  requireThat(input.role==='admin'||(input.role==='school'?schoolCodes.length:blockCodes.length),400,'Scoped roles require at least one code.');
  requireThat(typeof input.enabled==='boolean'&&typeof input.canExport==='boolean',400,'Enabled and export permission must be boolean.');
  const designation=clean(input.designation); requireThat(designation.length>0&&designation.length<=100,400,'Designation required (100 characters maximum).');
  return {email,role:input.role,designation,blockCodes,schoolCodes,enabled:input.enabled,canExport:input.canExport};
}
const serverFields=['Updated By','Updated By Designation','Last Updated Date & Time','MEO Verification Date'];
export function validatePatch(input,user,current,now=new Date().toISOString()) {
  requireThat(user.role!=='viewer',403,'Read-only account.');
  requireThat(input&&typeof input==='object'&&!Array.isArray(input),400,'Fields must be an object.');
  const next={};
  for(const [key,value] of Object.entries(input)) {
    requireThat(TRACKING.includes(key)&&!serverFields.includes(key),400,`Field cannot be edited: ${key}`);
    requireThat(typeof value==='string'&&value.length<=2000,400,`Invalid value for ${key}`);
    requireThat(!key.startsWith('MEO ')||['admin','meo'].includes(user.role),403,'MEO verification permission required.');
    next[key]=value.trim();
  }
  requireThat(Object.keys(next).length>0,400,'No changes supplied.');
  const merged={...current,...next};
  requireThat(!merged['Tracking Status']||STATUS.includes(merged['Tracking Status']),400,'Invalid tracking status.');
  requireThat(!merged['Follow-up Required']||['Yes','No'].includes(merged['Follow-up Required']),400,'Follow-up must be Yes or No.');
  requireThat(!merged['MEO Verification Status']||['Pending','Verified','Returned'].includes(merged['MEO Verification Status']),400,'Invalid verification status.');
  for(const key of ['Date of Admission','Next Follow-up Date','Student Tracking Date']) if(merged[key]) {
    const v=merged[key]; requireThat(/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v,400,`Invalid date: ${key}`);
  }
  if(merged['Present School UDISE Code']) requireThat(/^\d{11}$/.test(merged['Present School UDISE Code']),400,'Present UDISE must contain 11 digits.');
  if(merged['Tracking Status']==='Admitted') for(const key of ['Present School Name','Present School UDISE Code','Present Class','Date of Admission']) requireThat(merged[key],400,`${key} is required for admission.`);
  if(merged['Follow-up Required']==='Yes') requireThat(merged['Next Follow-up Date'],400,'Next follow-up date is required.');
  const changesTracking=Object.keys(next).some(k=>!k.startsWith('MEO '));
  requireThat(!(changesTracking&&next['MEO Verification Status']==='Verified'),400,'Save tracking changes before verifying them.');
  if(changesTracking) { next['MEO Verification Status']='Pending'; next['MEO Verification Remarks']=''; next['MEO Verification Date']=''; }
  else if(Object.hasOwn(next,'MEO Verification Status')) {
    if(next['MEO Verification Status']==='Returned') requireThat(merged['MEO Verification Remarks'],400,'Remarks required when returning a record.');
    next['MEO Verification Date']=now;
  }
  next['Updated By']=user.email; next['Updated By Designation']=user.designation; next['Last Updated Date & Time']=now;
  return next;
}
export function publicRecord(r) {
  // Sensitive family and identity fields never leave the Worker, including exports.
  const denied=new Set(['Aadhaar No.','Mobile No.','Mother Name','Father Name','Student State Code']);
  return {pen:r.pen,identityIssue:r.identityIssue,data:Object.fromEntries(Object.entries(r.data).filter(([key])=>!denied.has(key)))};
}
export function summarize(records) {
  const status=Object.fromEntries(STATUS.map(s=>[s,0])); const groups=new Map(); let verified=0,followups=0;
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  for(const r of records) {
    const d=r.data,s=clean(d['Tracking Status'])||'Not Started'; status[s]=(status[s]||0)+1;
    const key=clean(d['Block Code']);
    if(!groups.has(key)) groups.set(key,{code:key,name:d['Block Name']||'Unassigned',total:0,tracked:0,admitted:0,verified:0});
    const g=groups.get(key); g.total++; if(s!=='Not Started')g.tracked++; if(s==='Admitted')g.admitted++;
    if(d['MEO Verification Status']==='Verified'){verified++;g.verified++;}
    if(d['Follow-up Required']==='Yes'&&d['Next Follow-up Date']&&d['Next Follow-up Date']<=today)followups++;
  }
  return {total:records.length,status,tracked:records.length-(status['Not Started']||0),verified,followups,mandals:[...groups.values()].sort((a,b)=>a.name.localeCompare(b.name))};
}
