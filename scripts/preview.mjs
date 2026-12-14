// Loopback-only development preview. Never imported by Worker or copied to Pages.
// All changes exist only in this process; this server never contacts Google.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,relative,extname,sep} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {ORIGINAL,TRACKING,STATUS,HttpError,requireThat,parseRecords,publicRecord,summarize,validatePatch,validateUser,migrationPlan} from '../src/domain.js';
const port=Number(process.env.PREVIEW_PORT||4173),origin=`http://127.0.0.1:${port}`,root=resolve('dist');
const admin={email:'preview@example.test',role:'admin',designation:'Local preview administrator',enabled:true,canExport:true,blockCodes:[],schoolCodes:[]};
const users=new Map([[admin.email,admin]]),audit=[];let approval=null,migrated=false;
const today=new Date().toISOString().slice(0,10);
const values=[...Array(24)].map((_,i)=>{
  const block=i%3+1,school=i%6+1,status=STATUS[i%STATUS.length];
  const data=Object.fromEntries([...ORIGINAL,...TRACKING].map(h=>[h,'']));
  Object.assign(data,{'District Name':'Ananthapuramu','District Code':'00','Block Name':`Preview Mandal ${block}`,'Block Code':`00${block}`,'Last School Name':`Synthetic School ${school}`,'Last UDISE Code':`0000000000${school}`,'Student PEN':`000000${String(i+1).padStart(3,'0')}`,'Student Name':`Preview Student ${String(i+1).padStart(2,'0')}`,'Gender':i%2?'Female':'Male','Last Class':String(i%8+1),'Academic Year':'2026-27','Tracking Status':status,'MEO Verification Status':i%4===0&&status!=='Not Started'?'Verified':'Pending','Follow-up Required':i%3===0?'Yes':'No','Next Follow-up Date':i%3===0?today:'','Action Taken':status==='Not Started'?'':'Synthetic preview follow-up recorded.'});
  if(status==='Admitted')Object.assign(data,{'Present State':'Andhra Pradesh','Present District':'Ananthapuramu','Present School Name':`Synthetic School ${school}`,'Present School UDISE Code':data['Last UDISE Code'],'Present Class':String(i%8+1),'Date of Admission':today});
  return data;
});
const records=()=>parseRecords([[...ORIGINAL,...TRACKING],...values.map(d=>[...ORIGINAL,...TRACKING].map(h=>d[h]))]).records;
const version=d=>createHash('sha256').update(JSON.stringify(d)).digest('hex');
const log=(action,extra={})=>audit.unshift({at:new Date().toISOString(),actor:admin.email,action,...extra});
function filtered(params){return records().filter(r=>{const d=r.data,q=(params.get('search')||'').toLowerCase();return (!q||[r.pen,d['Student Name'],d['Last School Name']].some(v=>v.toLowerCase().includes(q)))&&(!params.get('block')||d['Block Code']===params.get('block'))&&(!params.get('school')||d['Last UDISE Code']===params.get('school'))&&(!params.get('status')||(d['Tracking Status']||'Not Started')===params.get('status'))&&(!params.get('verification')||(d['MEO Verification Status']||'Pending')===params.get('verification'))&&(!params.get('issues')||r.identityIssue);});}
async function body(req){let raw='';for await(const chunk of req){raw+=chunk;requireThat(raw.length<=16000,413,'Request too large.');}try{return JSON.parse(raw||'{}');}catch{throw new HttpError(400,'Invalid JSON.');}}
async function api(req,url){
  const p=url.pathname,m=req.method;
  if(!['GET','HEAD'].includes(m))requireThat(req.headers.origin===origin&&req.headers['x-requested-with']==='APSS',403,'Use the local preview application.');
  if(p==='/api/session')return {user:admin,statuses:STATUS,trackingFields:TRACKING};
  if(p==='/api/dashboard'){const rows=records();return {...summarize(rows),schools:[...new Map(rows.map(r=>[r.data['Last UDISE Code'],{code:r.data['Last UDISE Code'],name:r.data['Last School Name'],blockCode:r.data['Block Code']}])).values()],quality:{populated:rows.length,missingPEN:0,duplicateRecords:0},asOf:new Date().toISOString()};}
  if(p==='/api/students'){const rows=filtered(url.searchParams),page=Math.max(1,Number(url.searchParams.get('page'))||1);return {students:rows.slice((page-1)*25,page*25).map(publicRecord),total:rows.length,page,pageSize:25};}
  const match=p.match(/^\/api\/students\/([^/]+)$/);
  if(match){const r=records().find(r=>r.pen===decodeURIComponent(match[1]));requireThat(r,404,'Preview student not found.');if(m==='GET')return {...publicRecord(r),version:version(r.data)};if(m==='PATCH'){const input=await body(req);requireThat(input.version===version(r.data),409,'Record changed. Reload before saving.');Object.assign(values[r.row-2],validatePatch(input.fields,admin,r.data));log('preview.student.saved',{pen:r.pen});return {saved:true};}}
  if(p==='/api/users'){if(m==='PUT'){const user=validateUser(await body(req));requireThat(user.email!==admin.email||(user.role==='admin'&&user.enabled),409,'Keep the preview administrator enabled.');users.set(user.email,user);log('preview.user.saved',{target:user.email});return {user};}return {users:[...users.values()]};}
  if(p==='/api/audit')return {events:audit.slice(0,100)};
  if(p==='/api/operations')return {operations:[]};
  if(p==='/api/setup/check')return {mode:'LOCAL PREVIEW — SYNTHETIC DATA',spreadsheetId:'1FTlgPmlqrfooSo8fnBd_aJ6G4XWG5NjPytlRJDEyZP0',editorAccess:'not checked — no Google connection in preview',quality:{populated:values.length,missingPEN:0,duplicateRecords:0},migration:migrationPlan(migrated?[...ORIGINAL,...TRACKING]:ORIGINAL,migrated?47:25)};
  if(p==='/api/migration/preview'){approval=randomUUID();return {approvalId:approval,...migrationPlan(migrated?[...ORIGINAL,...TRACKING]:ORIGINAL,migrated?47:25)};}
  if(p==='/api/migration/apply'){const input=await body(req);requireThat(approval&&input.approvalId===approval&&input.confirmation==='ADD TRACKING COLUMNS',409,'Preview and confirm first.');const applied=migrated?0:22;migrated=true;approval=null;log('preview.migration.simulated');return {applied,addedColumns:applied};}
  if(p==='/api/export'){
    const input=await body(req),rows=filtered(new URLSearchParams(input.filters||{}));let headers,data;
    if(input.report==='mandal'){headers=['code','name','total','tracked','admitted','verified'];data=summarize(rows).mandals;}
    else if(input.report==='school'){headers=['code','name','total','tracked','verified'];const groups=new Map();for(const r of rows){const d=r.data,key=d['Last UDISE Code'];if(!groups.has(key))groups.set(key,{code:key,name:d['Last School Name'],total:0,tracked:0,verified:0});const g=groups.get(key);g.total++;if(d['Tracking Status']!=='Not Started')g.tracked++;if(d['MEO Verification Status']==='Verified')g.verified++;}data=[...groups.values()];}
    else{data=rows.map(r=>publicRecord(r).data);headers=Object.keys(data[0]||{});}
    log('preview.report.export',{report:input.report});return {headers,rows:data.map(d=>headers.map(h=>String(d[h]??''))),generatedAt:new Date().toISOString(),generatedBy:admin.email};
  }
  throw new HttpError(404,'Preview endpoint not available.');
}
const server=createServer(async(req,res)=>{
  const send=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(value));};
  try{
    requireThat(req.headers.host===`127.0.0.1:${port}`,403,'Loopback preview only.');const url=new URL(req.url,origin);
    if(url.pathname.startsWith('/api/')){send(200,await api(req,url));return;}
    if(url.pathname==='/cdn-cgi/access/logout'){res.writeHead(302,{Location:'/'});res.end();return;}
    if(url.pathname==='/__preview.css'){res.writeHead(200,{'Content-Type':'text/css'});res.end('.preview-banner{position:fixed;bottom:12px;left:50%;transform:translateX(-50%);z-index:1000;max-width:calc(100vw - 24px);padding:9px 15px;border:1px solid #d7b56c;border-radius:8px;background:#fff5d9;color:#654d1e;font:600 11px/1.5 "Segoe UI",sans-serif;text-align:center;box-shadow:0 3px 15px #0001;pointer-events:none}body{padding-bottom:44px}');return;}
    const path=resolve(root,'.'+decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname)),rel=relative(root,path);requireThat(rel&&!rel.startsWith('..'+sep)&&rel!=='..'&&!rel.includes(':')&&!rel.startsWith(sep),403,'Invalid file path.');
    let file=await readFile(path);if(extname(path)==='.html')file=Buffer.from(file.toString().replace('</head>','<link rel="stylesheet" href="/__preview.css"></head>').replace('<body>','<body><div class="preview-banner" role="status">LOCAL PREVIEW · Synthetic students · Changes stay in memory · No Google connection</div>'));
    const types={'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2','.woff':'font/woff','.ttf':'font/ttf'};
    res.writeHead(200,{'Content-Type':types[extname(path)]||'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' blob: data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'"});res.end(file);
  }catch(error){send(error.status||404,{error:error.status?error.message:'Local preview file not found. Run npm run build first.'});}
});
server.listen(port,'127.0.0.1',()=>console.log(`APSS local preview: ${origin}\nSynthetic data only. Changes reset when this server restarts.`));
server.on('error',error=>{console.error(error.code==='EADDRINUSE'?`Port ${port} is already in use. Choose another PREVIEW_PORT.`:error.message);process.exitCode=1;});
