import {importPKCS8,SignJWT} from 'jose';
import {HttpError,requireThat} from './domain.js';
let tokenCache;
export class Sheets {
  constructor(env) { this.env=env; this.root=`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(env.SPREADSHEET_ID)}`; }
  async token() {
    if(tokenCache&&tokenCache.expires>Date.now()+60000) return tokenCache.token;
    let account; try { account=JSON.parse(this.env.GOOGLE_SERVICE_ACCOUNT); } catch { throw new HttpError(503,'Service account configuration is missing or invalid.'); }
    requireThat(account.private_key&&account.client_email,503,'Service account is not configured.');
    const key=await importPKCS8(account.private_key,'RS256');
    const assertion=await new SignJWT({scope:'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive.metadata.readonly'}).setProtectedHeader({alg:'RS256',typ:'JWT'}).setIssuer(account.client_email).setAudience('https://oauth2.googleapis.com/token').setIssuedAt().setExpirationTime('1h').sign(key);
    const response=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion})});
    requireThat(response.ok,502,'Google authentication failed. Check service account configuration.');
    const data=await response.json(); tokenCache={token:data.access_token,expires:Date.now()+data.expires_in*1000}; return data.access_token;
  }
  async request(path='',method='GET',body) {
    const response=await fetch(this.root+path,{method,headers:{Authorization:`Bearer ${await this.token()}`,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
    // Never relay upstream error bodies: they can contain student data or configuration.
    if(!response.ok) throw new HttpError(response.status===429?503:502,response.status===403?'Google denied access. Verify spreadsheet Editor sharing and Sheets API enablement.':`Google Sheets request failed (${response.status}). Refresh before retrying a write.`);
    return response.json();
  }
  range(a1) { const name=this.env.SHEET_NAME||'Master'; return `'${name.replaceAll("'","''")}'!${a1}`; }
  async values(a1) { return (await this.request(`/values/${encodeURIComponent(this.range(a1))}?valueRenderOption=FORMATTED_VALUE`)).values||[]; }
  async metadata() { return this.request('?fields=sheets(properties),spreadsheetId'); }
  async batchValues(ranges) {
    const requested=ranges.map(r=>this.range(r)),result=await this.request('/values:batchGetByDataFilter','POST',{dataFilters:requested.map(a1Range=>({a1Range})),majorDimension:'ROWS',valueRenderOption:'FORMATTED_VALUE'}),matched=new Map();
    for(const item of result.valueRanges||[])for(const filter of item.dataFilters||[])if(filter.a1Range)matched.set(filter.a1Range,item.valueRange?.values||[]);
    return requested.map(range=>{requireThat(matched.has(range),502,'Google returned an incomplete range response.');return matched.get(range);});
  }
  async write(data) { return this.request('/values:batchUpdate','POST',{valueInputOption:'RAW',data:data.map(d=>({...d,range:this.range(d.range)}))}); }
  async batch(requests) { return this.request(':batchUpdate','POST',{requests}); }
}
