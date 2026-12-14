// UI regression fixture only: no live student data or authentication bypass ships.
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const root=resolve('dist'),statuses=['Not Started','In Progress','Admitted','Migrated','Not Traceable','Other'];
let saved=null,exported=false,role='admin';
const student={pen:'000001',identityIssue:'',version:'test-v1',data:{'Student Name':'Synthetic Test Student','Student PEN':'000001','Block Name':'Test Mandal','Block Code':'001','Last School Name':'Test School','Last UDISE Code':'00123456789','Last Class':'5','Tracking Status':'In Progress','MEO Verification Status':'Pending','Action Taken':'School contacted'}};
const summary={total:2,tracked:1,verified:0,followups:1,status:Object.fromEntries(statuses.map(s=>[s,['Not Started','In Progress'].includes(s)?1:0])),mandals:[{code:'001',name:'Test Mandal',total:2,tracked:1,admitted:0,verified:0}],schools:[{code:'00123456789',name:'Test School',blockCode:'001'}],quality:{populated:2,missingPEN:0,duplicateRecords:0},asOf:'2026-12-14T10:00:00.000Z'};
const server=createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,'http://localhost');
    if(url.pathname.startsWith('/api/')){
      let result;
      if(url.pathname==='/api/session')result={user:{email:'tester@example.test',role,designation:'Test account',canExport:role==='admin'},statuses};
      else if(url.pathname==='/api/dashboard')result=summary;
      else if(url.pathname==='/api/students')result={students:[student],total:1,page:1,pageSize:25};
      else if(url.pathname==='/api/students/000001'&&req.method==='GET')result=student;
      else if(url.pathname==='/api/students/000001'&&req.method==='PATCH'){let text='';for await(const chunk of req)text+=chunk;saved=JSON.parse(text);result={saved:true};}
      else if(url.pathname==='/api/export'){exported=true;result={headers:['Student PEN','Student Name'],rows:[['000001','=FORMULA_AS_TEXT']],generatedAt:'2026-12-14T10:00:00.000Z',generatedBy:'tester@example.test'};}
      else if(url.pathname==='/api/migration/preview')result={approvalId:'review-fixture',addColumns:22,changes:[{column:'Z',header:'Tracking Status'}]};
      else if(url.pathname==='/api/users')result={users:[]};
      else result={error:'No fixture'};
      res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(result));return;
    }
    const path=resolve(root,'.'+(url.pathname==='/'?'/index.html':url.pathname));if(!path.startsWith(root+'\\'))throw new Error('Outside root');
    const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2','.ttf':'font/ttf'};
    res.writeHead(200,{'Content-Type':types[extname(path)]||'application/octet-stream','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' blob: data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; worker-src 'none'"});res.end(await readFile(path));
  }catch{res.writeHead(404);res.end('Not found');}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base=`http://127.0.0.1:${server.address().port}`;
let browser;
try{
  browser=await chromium.launch({channel:'chrome',headless:true});const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true});const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.goto(base);await page.waitForFunction(()=>document.querySelector('#metric-total').textContent==='2');
  assert.equal(await page.locator('#chart-legend .legend-item').count(),6);
  for(const width of [1440,1024,820,768,390,320]){await page.setViewportSize({width,height:1000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),`No body overflow at ${width}`);}
  await page.setViewportSize({width:1440,height:1000});await page.getByRole('link',{name:'Student register',exact:true}).click();await page.getByRole('button',{name:'Open record'}).click();await page.waitForSelector('dialog[open]');
  await page.getByLabel('Action Taken',{exact:true}).fill('Synthetic follow-up change');await page.getByRole('button',{name:'Save tracking update'}).click();await page.waitForSelector('dialog:not([open])',{state:'attached'});assert.equal(saved.fields['Action Taken'],'Synthetic follow-up change');assert.equal(saved.version,'test-v1');assert.ok(!Object.hasOwn(saved.fields,'Student Name'));
  await page.getByRole('link',{name:'Reports & exports'}).click();const download=page.waitForEvent('download');await page.getByRole('button',{name:'Generate report'}).click();const file=await download;assert.ok(file.suggestedFilename().endsWith('.xlsx'));assert.ok(exported);
  await mkdir('test-results',{recursive:true});await file.saveAs('test-results/report.xlsx');
  const {default:ExcelJS}=await import('exceljs');const workbook=new ExcelJS.Workbook();await workbook.xlsx.readFile('test-results/report.xlsx');assert.equal(workbook.worksheets[0].getCell('A2').value,'000001');assert.equal(workbook.worksheets[0].getCell('B2').value,'=FORMULA_AS_TEXT');
  await page.goto(base+'/#admin');await page.getByRole('button',{name:'Preview proposed changes'}).click();await page.waitForSelector('#migration-preview:not([hidden])');assert.match(await page.locator('#migration-changes').textContent(),/Z: Tracking Status/);
  role='school';await page.goto(base+'/?fixture=school#students');await page.getByRole('button',{name:'Open record'}).click();await page.waitForSelector('dialog[open]');assert.ok(await page.locator('[name="MEO Verification Status"]').isDisabled());assert.ok(await page.getByLabel('Action Taken',{exact:true}).isEnabled());await page.getByRole('button',{name:'Cancel',exact:true}).click();assert.ok(await page.locator('[data-view="admin"]').isHidden());
  role='viewer';await page.reload();await page.getByRole('button',{name:'Open record'}).click();assert.ok(await page.getByLabel('Action Taken',{exact:true}).isDisabled());assert.ok(await page.getByRole('button',{name:'Save tracking update'}).isHidden());
  assert.deepEqual(errors,[]);console.log('PASS: 6 viewport widths, chart, register, tracking save, migration preview, XLSX values and role-aware forms. No browser errors under production CSP.');
}finally{await browser?.close();server.close();}
