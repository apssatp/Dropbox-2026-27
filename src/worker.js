import {createRemoteJWKSet,jwtVerify} from 'jose';
import {Sheets} from './google.js';
import {ORIGINAL,TRACKING,STATUS,SNAPSHOT_FIELDS,HttpError,requireThat,clean,col,headerMap,migrationPlan,parseRecords,parseSnapshot,inScope,validateUser,validatePatch,publicRecord,summarize} from './domain.js';

const security={'Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"};
export const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{...security,'Content-Type':'application/json; charset=utf-8'}});
const fail=error=>json({error:error instanceof HttpError?error.message:'The request could not be completed. Contact the administrator.',requestId:crypto.randomUUID()},error instanceof HttpError?error.status:500);
let jwks,issuer;
export async function authenticate(request,env) {
  requireThat(/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(env.ACCESS_TEAM_DOMAIN||'')&&!env.ACCESS_TEAM_DOMAIN.startsWith('REPLACE'),503,'Cloudflare Access is not configured.');
  requireThat(env.ACCESS_AUD&&!env.ACCESS_AUD.startsWith('REPLACE'),503,'Cloudflare Access audience is not configured.');
  const expected=`https://${env.ACCESS_TEAM_DOMAIN}`;
  if(issuer!==expected) { issuer=expected; jwks=createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`)); }
  const token=request.headers.get('Cf-Access-Jwt-Assertion'); requireThat(token,401,'Sign in through Cloudflare Access.');
  try { const {payload}=await jwtVerify(token,jwks,{issuer:expected,audience:env.ACCESS_AUD,algorithms:['RS256'],requiredClaims:['exp','iat','sub','email']}); requireThat(typeof payload.email==='string',401,'Email identity required.'); return payload.email.toLowerCase(); }
  catch { throw new HttpError(401,'Session is invalid or expired. Sign in again.'); }
}
export default {
  async fetch(request,env) {
    try {
      const path=new URL(request.url).pathname;
      if(path==='/api/health'&&request.method==='GET')return json({service:'apss-dropbox-tracking',status:'available',year:'2026-27'});
      requireThat(path.startsWith('/api/'),404,'Not found.');
      const email=await authenticate(request,env);
      if(!['GET','HEAD'].includes(request.method)) {
        requireThat(request.headers.get('Origin')===env.APP_ORIGIN,403,'Request origin is not allowed.');
        requireThat(request.headers.get('Content-Type')?.split(';')[0]==='application/json'&&request.headers.get('X-Requested-With')==='APSS',415,'JSON application request required.');
      }
      const headers=new Headers(request.headers); headers.set('X-Verified-Email',email);
      return await env.REGISTRY.get(env.REGISTRY.idFromName('district-2026-27')).fetch(new Request(request,{headers}));
    } catch(error) { return fail(error); }
  }
};
export async function digest(value) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value))))].map(n=>n.toString(16).padStart(2,'0')).join(''); }
async function body(request) {
  requireThat(Number(request.headers.get('Content-Length')||0)<=16000,413,'Request too large.');
  const reader=request.body?.getReader(); requireThat(reader,400,'Request body required.'); let length=0; const chunks=[];
  while(true) { const {done,value}=await reader.read(); if(done)break; length+=value.length; if(length>16000){await reader.cancel();throw new HttpError(413,'Request too large.');} chunks.push(value); }
  const bytes=new Uint8Array(length);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}
  try {return JSON.parse(new TextDecoder().decode(bytes));} catch {throw new HttpError(400,'Invalid JSON.');}
}

export class DistrictRegistry {
  constructor(ctx,env) {this.ctx=ctx;this.env=env;this.store=ctx.storage;this.sheets=new Sheets(env);this.tail=Promise.resolve();this.rates=new Map();}
  async fetch(request) {
    // One queue for the entire district: prevents concurrent app writes and stale checks
    // interleaving across isolates. Google Sheets remains the student system of record.
    const previous=this.tail;let release;this.tail=new Promise(resolve=>{release=resolve;});await previous;
    try {return await this.handle(request);}catch(error){return fail(error);}finally{release();}
  }
  async actor(email) {
    if(!await this.store.get('initialized')) {
      requireThat(email===this.env.BOOTSTRAP_ADMIN_EMAIL?.toLowerCase(),403,'Ask the district administrator to authorize your account.');
      const admin={email,role:'admin',enabled:true,designation:'District Administrator',blockCodes:[],schoolCodes:[],canExport:false};
      await this.store.transaction(async tx=>{await tx.put(`user:${email}`,admin);await tx.put('initialized',true);});
    }
    const user=await this.store.get(`user:${email}`); requireThat(user?.enabled,403,'Your account is not authorized or is disabled.');return user;
  }
  rate(email) {
    const now=Date.now(),entry=this.rates.get(email)||{start:now,count:0};
    if(now-entry.start>60000){entry.start=now;entry.count=0;}entry.count++;this.rates.set(email,entry);
    if(this.rates.size>5000)for(const [k,v] of this.rates)if(now-v.start>60000)this.rates.delete(k);
    requireThat(entry.count<=90,429,'Too many requests. Try again in one minute.');
  }
  async audit(user,action,detail={}) {const id=`audit:${new Date().toISOString()}:${crypto.randomUUID()}`;await this.store.put(id,{id,at:new Date().toISOString(),actor:user.email,action,...detail});return id;}
  admin(user){requireThat(user.role==='admin',403,'District administrator permission required.');}
  async load(fresh=false) {
    if(!fresh&&this.cache&&this.cache.until>Date.now())return this.cache.data;
    const headers=((await this.sheets.values('1:1'))[0]||[]).slice(0,47),map=headerMap(headers),fields=SNAPSHOT_FIELDS.filter(h=>map.has(h));
    const ranges=await this.sheets.batchValues(fields.map(h=>`${col(map.get(h))}2:${col(map.get(h))}`));
    const data=parseSnapshot(headers,Object.fromEntries(fields.map((h,i)=>[h,ranges[i]])));this.cache={data,until:Date.now()+60000};return data;
  }
  async schema() {
    const [rows,metadata]=await Promise.all([this.sheets.values('1:1'),this.sheets.metadata()]);
    const sheet=metadata.sheets?.find(s=>s.properties.title===(this.env.SHEET_NAME||'Master'))?.properties;
    requireThat(sheet&&String(sheet.sheetId)===String(this.env.SHEET_GID),409,'Master sheet GID does not match configuration.');
    const headers=rows[0]||[],plan=migrationPlan(headers,sheet.gridProperties.columnCount);
    return {headers,sheet,plan,fingerprint:await digest({headers,columns:sheet.gridProperties.columnCount,gid:sheet.sheetId})};
  }
  async handle(request) {
    const url=new URL(request.url),p=url.pathname,m=request.method,email=request.headers.get('X-Verified-Email');
    requireThat(email,401,'Verified identity required.');const user=await this.actor(email);this.rate(email);
    if(p==='/api/session'&&m==='GET')return json({user,statuses:STATUS,trackingFields:TRACKING.filter(h=>!['Updated By','Updated By Designation','Last Updated Date & Time','MEO Verification Date'].includes(h))});
    if(p==='/api/users') {
      this.admin(user);
      if(m==='GET')return json({users:[...(await this.store.list({prefix:'user:'})).values()]});
      if(m==='PUT') {
        const next=validateUser(await body(request));const existing=await this.store.get(`user:${next.email}`);
        if(existing?.role==='admin'&&existing.enabled&&(next.role!=='admin'||!next.enabled)) {
          const admins=[...(await this.store.list({prefix:'user:'})).values()].filter(u=>u.enabled&&u.role==='admin');requireThat(admins.length>1,409,'The last active administrator cannot be removed.');
        }
        await this.audit(user,'user.change',{target:next.email,role:next.role,enabled:next.enabled,canExport:next.canExport});
        await this.store.put(`user:${next.email}`,next);return json({user:next});
      }
    }
    if(p==='/api/audit'&&m==='GET') {this.admin(user);return json({events:[...(await this.store.list({prefix:'audit:',reverse:true,limit:100})).values()]});}
    if(p==='/api/setup/check'&&m==='GET') {
      this.admin(user);const schema=await this.schema();
      const token=await this.sheets.token();
      const response=await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(this.env.SPREADSHEET_ID)}?fields=capabilities(canEdit)`,{headers:{Authorization:`Bearer ${token}`}});
      let editorAccess='unverified';if(response.ok)editorAccess=(await response.json()).capabilities?.canEdit?'verified':'denied';
      const {quality}=await this.load(true);
      return json({spreadsheetId:this.env.SPREADSHEET_ID,sheetName:this.env.SHEET_NAME||'Master',gid:schema.sheet.sheetId,editorAccess,quality,migration:schema.plan,notice:editorAccess==='unverified'?'Enable Drive API for the existing Google project and recheck; do not infer Editor access from a successful read.':undefined});
    }
    if(p==='/api/migration/preview'&&m==='POST') {
      this.admin(user);await body(request);const schema=await this.schema();const approvalId=crypto.randomUUID();
      await this.store.put(`approval:${user.email}`,{approvalId,fingerprint:schema.fingerprint,expires:Date.now()+600000});
      return json({approvalId,expiresInSeconds:600,...schema.plan,warning:'Only missing tracking headers will be added. A:Y will be preserved. Review before applying.'});
    }
    if(p==='/api/migration/apply'&&m==='POST') {
      this.admin(user);const input=await body(request),approval=await this.store.get(`approval:${user.email}`);
      requireThat(approval&&approval.approvalId===input.approvalId&&approval.expires>Date.now()&&input.confirmation==='ADD TRACKING COLUMNS',409,'Preview the migration and explicitly confirm it first.');
      const schema=await this.schema();requireThat(schema.fingerprint===approval.fingerprint,409,'Headers changed. Preview the migration again.');
      const requests=[];if(schema.plan.addColumns)requests.push({appendDimension:{sheetId:schema.sheet.sheetId,dimension:'COLUMNS',length:schema.plan.addColumns}});
      for(const change of schema.plan.changes)requests.push({updateCells:{range:{sheetId:schema.sheet.sheetId,startRowIndex:0,endRowIndex:1,startColumnIndex:change.index,endColumnIndex:change.index+1},rows:[{values:[{userEnteredValue:{stringValue:change.header}}]}],fields:'userEnteredValue'}});
      const auditId=await this.audit(user,'migration.requested',{columns:schema.plan.changes.map(c=>c.column),state:'prepared'});
      if(requests.length)await this.sheets.batch(requests);
      await this.store.put(auditId,{...(await this.store.get(auditId)),state:'completed'});await this.store.delete(`approval:${user.email}`);this.cache=null;
      return json({applied:schema.plan.changes.length,addedColumns:schema.plan.addColumns});
    }
    if(p==='/api/operations'&&m==='GET') {this.admin(user);return json({operations:[...(await this.store.list({prefix:'pending:'})).values()].map(o=>({pen:o.pen,id:o.id,actor:o.actor,at:o.at}))});}
    if(p==='/api/operations/reconcile'&&m==='POST') {
      this.admin(user);const input=await body(request),pending=await this.store.get(`pending:${clean(input.pen)}`);requireThat(pending,404,'No unresolved operation.');
      const data=await this.load(true),record=data.records.find(r=>r.pen===pending.pen&&!r.identityIssue);requireThat(record,409,'Student identity needs review.');
      const header=[...data.map.entries()].reduce((a,[h,i])=>{a[i]=h;return a;},[]),full=parseRecords([header,((await this.sheets.values(`${record.row}:${record.row}`))[0]||[]).slice(0,47)]).records[0];
      requireThat(full&&full.pen===pending.pen,409,'Source row changed. Refresh and retry.');const actual=await digest(full.data);
      requireThat(actual===pending.before||actual===pending.after,409,'The sheet differs from both recorded versions. Resolve with a database administrator before unlocking.');
      await this.audit(user,'student.reconciled',{pen:pending.pen,outcome:actual===pending.after?'applied':'not applied',operationId:pending.id});
      await this.store.delete(`pending:${pending.pen}`);return json({outcome:actual===pending.after?'applied':'not applied'});
    }
    if(p==='/api/dashboard'&&m==='GET') {
      const {records,quality}=await this.load(),scoped=records.filter(r=>inScope(user,r));
      const schools=[...new Map(scoped.map(r=>[r.data['Last UDISE Code'],{code:r.data['Last UDISE Code'],name:r.data['Last School Name'],blockCode:r.data['Block Code']}])).values()];
      return json({...summarize(scoped),schools,quality:user.role==='admin'?quality:{populated:scoped.length,identityIssues:scoped.filter(r=>r.identityIssue).length},asOf:new Date().toISOString()});
    }
    if(p==='/api/students'&&m==='GET') {
      const data=await this.load();let records=this.filtered(data.records,user,url.searchParams);
      const page=Math.max(1,parseInt(url.searchParams.get('page')||'1',10)||1),size=25;
      return json({total:records.length,page,pageSize:size,students:records.slice((page-1)*size,page*size).map(publicRecord)});
    }
    if(p==='/api/export'&&m==='POST') {
      requireThat(user.canExport,403,'Export permission has not been granted.');const input=await body(request);
      requireThat(['mandal','school','students'].includes(input.report),400,'Invalid report.');
      const data=await this.load(),records=this.filtered(data.records,user,new URLSearchParams(input.filters||{}));
      requireThat(records.length<=10000,422,'Narrow filters to 10,000 students or fewer per export.');
      let rows,headers;
      if(input.report==='mandal'){rows=summarize(records).mandals;headers=['code','name','total','tracked','admitted','verified'];}
      else if(input.report==='school'){
        const groups=new Map();for(const r of records){const d=r.data,key=d['Last UDISE Code'];if(!groups.has(key))groups.set(key,{code:key,name:d['Last School Name'],mandal:d['Block Name'],total:0,tracked:0,verified:0});const g=groups.get(key);g.total++;if(d['Tracking Status']&&d['Tracking Status']!=='Not Started')g.tracked++;if(d['MEO Verification Status']==='Verified')g.verified++;}rows=[...groups.values()];headers=['code','name','mandal','total','tracked','verified'];
      }else{
        rows=[];const header=[...data.map.entries()].reduce((a,[h,i])=>{a[i]=h;return a;},[]);
        for(let start=0;start<records.length;start+=500){const selected=records.slice(start,start+500),values=await this.sheets.batchValues(selected.map(r=>`${r.row}:${r.row}`));for(let i=0;i<selected.length;i++){const full=parseRecords([header,(values[i]?.[0]||[]).slice(0,47)]).records[0];requireThat(full&&full.pen===selected[i].pen&&inScope(user,full),409,'Source rows changed during export. Refresh and retry.');rows.push(publicRecord(full).data);}}
        headers=[...ORIGINAL,...TRACKING].filter(h=>!['Aadhaar No.','Mobile No.','Mother Name','Father Name','Student State Code'].includes(h));
      }
      await this.audit(user,'report.export',{report:input.report,recordCount:records.length});
      return json({headers,rows:rows.map(r=>headers.map(h=>String(r[h]??''))),generatedAt:new Date().toISOString(),generatedBy:user.email});
    }
    const match=p.match(/^\/api\/students\/([^/]+)$/);
    if(match&&['GET','PATCH'].includes(m)) {
      let pen;try{pen=decodeURIComponent(match[1]);}catch{throw new HttpError(400,'Invalid PEN.');}
      const data=await this.load(true),matches=data.records.filter(r=>r.pen===pen);
      requireThat(matches.length===1&&!matches[0].identityIssue,409,'PEN is missing, duplicated, or unknown. Administrator review required.');
      const selected=matches[0];requireThat(inScope(user,selected),403,'Student is outside your assigned scope.');
      const header=[...data.map.entries()].reduce((a,[h,i])=>{a[i]=h;return a;},[]),fullRow=((await this.sheets.values(`${selected.row}:${selected.row}`))[0]||[]).slice(0,47);
      const record=parseRecords([header,fullRow]).records[0];requireThat(record&&record.pen===pen&&inScope(user,record),409,'Source row changed. Refresh and retry.');record.row=selected.row;
      const version=await digest(record.data);
      if(m==='GET')return json({...publicRecord(record),version});
      requireThat(!await this.store.get(`pending:${pen}`),409,'An earlier save has an uncertain outcome. Ask the administrator to reconcile it.');
      const input=await body(request);requireThat(input.version===version,409,'This record changed. Reload it before saving.');
      TRACKING.forEach(h=>requireThat(data.map.has(h),409,'An administrator must apply the tracking schema migration first.'));
      // Validate all original columns remain intact before any write.
      migrationPlan([...data.map.entries()].reduce((a,[h,i])=>{a[i]=h;return a;},[]),47);
      const patch=validatePatch(input.fields,user,record.data);
      const at=new Date().toISOString(),id=crypto.randomUUID(),after=await digest({...record.data,...patch});
      await this.store.put(`pending:${pen}`,{id,pen,actor:user.email,at,before:version,after});
      await this.audit(user,'student.save.requested',{pen,operationId:id,fields:Object.keys(patch)});
      try {
        await this.sheets.write(Object.entries(patch).map(([h,value])=>({range:`${col(data.map.get(h))}${record.row}`,values:[[value]]})));
        await this.audit(user,'student.save.completed',{pen,operationId:id});
        await this.store.delete(`pending:${pen}`);this.cache=null;
      }catch{this.cache=null;throw new HttpError(503,'Save outcome needs administrator reconciliation. Do not repeat the change.');}
      return json({saved:true});
    }
    throw new HttpError(404,'Endpoint not found.');
  }
  filtered(records,user,params) {
    const search=clean(params.get('search')).toLowerCase(),block=clean(params.get('block')),school=clean(params.get('school')),status=clean(params.get('status')),verification=clean(params.get('verification'));
    return records.filter(r=>{const d=r.data;return inScope(user,r)&&(!search||[r.pen,d['Student Name'],d['Last School Name']].some(v=>String(v).toLowerCase().includes(search)))&&(!block||d['Block Code']===block)&&(!school||d['Last UDISE Code']===school)&&(!status||(d['Tracking Status']||'Not Started')===status)&&(!verification||(d['MEO Verification Status']||'Pending')===verification)&&(!params.get('issues')||!!r.identityIssue);});
  }
}
