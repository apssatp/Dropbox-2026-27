// Management diagnostic for `wrangler dev --remote` only. Never deploy this
// entry point as the production API. Cloudflare preview authorization protects
// the remote invocation; the local listener must stay bound to 127.0.0.1.
import {Sheets} from '../src/google.js';
import {SNAPSHOT_FIELDS,col,headerMap,parseSnapshot,migrationPlan,requireThat,HttpError} from '../src/domain.js';
export {DistrictRegistry} from '../src/worker.js';
export default {
  async fetch(request,env) {
    const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
    if(request.method!=='GET'||new URL(request.url).pathname!=='/connection-check')return reply({error:'Not found.'},404);
    try {
      requireThat(env.SPREADSHEET_ID==='1FTlgPmlqrfooSo8fnBd_aJ6G4XWG5NjPytlRJDEyZP0',409,'The Worker is not configured for the replacement spreadsheet.');
      requireThat(env.SHEET_NAME==='Master',409,'The Worker sheet name must be Master.');
      const sheets=new Sheets(env),metadata=await sheets.metadata();
      const master=metadata.sheets?.find(s=>s.properties.title==='Master')?.properties;
      requireThat(master&&String(master.sheetId)==='38446499',409,'Master tab GID does not match the required spreadsheet.');
      const headers=(await sheets.values('1:1'))[0]||[],map=headerMap(headers),fields=SNAPSHOT_FIELDS.filter(h=>map.has(h));
      const ranges=await sheets.batchValues(fields.map(h=>`${col(map.get(h))}2:${col(map.get(h))}`));
      const snapshot=parseSnapshot(headers,Object.fromEntries(fields.map((h,i)=>[h,ranges[i]])));
      const drive=await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(env.SPREADSHEET_ID)}?fields=capabilities(canEdit),permissions(role,type,emailAddress)`,{headers:{Authorization:`Bearer ${await sheets.token()}`}});
      let editorAccess='unverified',driveCheckStatus=drive.status,driveCheckReason,serviceAccountRole;
      if(drive.ok){const data=await drive.json();editorAccess=data.capabilities?.canEdit?'verified':'denied';const accountEmail=JSON.parse(env.GOOGLE_SERVICE_ACCOUNT).client_email;serviceAccountRole=data.permissions?.find(p=>p.emailAddress===accountEmail)?.role;}
      else{const error=await drive.json().catch(()=>({})),reason=error.error?.details?.find(d=>d.reason)?.reason||error.error?.errors?.[0]?.reason;if(typeof reason==='string'&&/^[A-Za-z_]+$/.test(reason))driveCheckReason=reason;}
      let migration;try{migration=migrationPlan(headers,master.gridProperties.columnCount);}catch(e){migration={needsReview:true,message:e instanceof HttpError?e.message:'Schema review required.'};}
      return reply({googleSheetsConnected:true,targetSpreadsheetMatches:true,masterSheetFound:true,gidMatches:true,editorAccess,serviceAccountRole,driveCheckStatus,driveCheckReason,quality:snapshot.quality,migration,readOnly:true,studentDataReturned:false});
    }catch(e){return reply({googleSheetsConnected:false,error:e instanceof HttpError?e.message:'Connection check failed. Review the encrypted service-account configuration.',readOnly:true},e instanceof HttpError?e.status:500);}
  }
};
