import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPair,exportJWK,SignJWT} from 'jose';
import worker from '../src/worker.js';
test('Access cryptographic verification and origin checks reject forged, expired, wrong-audience and CSRF requests',async()=>{
  const {privateKey,publicKey}=await generateKeyPair('RS256'),jwk=await exportJWK(publicKey);jwk.kid='test-key';jwk.alg='RS256';jwk.use='sig';
  const originalFetch=globalThis.fetch;globalThis.fetch=async()=>new Response(JSON.stringify({keys:[jwk]}),{headers:{'Content-Type':'application/json'}});
  const env={ACCESS_TEAM_DOMAIN:'security-test.cloudflareaccess.com',ACCESS_AUD:'expected-aud',APP_ORIGIN:'https://app.example.test',REGISTRY:{idFromName:()=>1,get:()=>({fetch:async r=>new Response(JSON.stringify({email:r.headers.get('X-Verified-Email')}),{headers:{'Content-Type':'application/json'}})})}};
  const sign=({aud='expected-aud',iss='https://security-test.cloudflareaccess.com',exp='1h'}={})=>new SignJWT({email:'staff@example.test'}).setProtectedHeader({alg:'RS256',kid:'test-key'}).setIssuer(iss).setAudience(aud).setSubject('staff').setIssuedAt().setExpirationTime(exp).sign(privateKey);
  const request=(token,origin='https://app.example.test')=>new Request('https://app.example.test/api/users',{method:'PUT',headers:{'Cf-Access-Jwt-Assertion':token,'X-Verified-Email':'attacker@example.test',Origin:origin,'Content-Type':'application/json','X-Requested-With':'APSS'},body:'{}'});
  try {
    const token=await sign();let r=await worker.fetch(request(token),env);assert.equal(r.status,200);assert.equal((await r.json()).email,'staff@example.test');
    assert.equal((await worker.fetch(request(token,'https://evil.example.test'),env)).status,403);
    for(const claims of [{aud:'other-aud'},{iss:'https://evil.example.test'},{exp:1}])assert.equal((await worker.fetch(request(await sign(claims)),env)).status,401);
    const pieces=token.split('.');pieces[1]=Buffer.from(JSON.stringify({email:'attacker@example.test',iss:'https://security-test.cloudflareaccess.com',aud:'expected-aud',exp:9999999999})).toString('base64url');
    assert.equal((await worker.fetch(request(pieces.join('.')),env)).status,401);
  }finally{globalThis.fetch=originalFetch;}
});
