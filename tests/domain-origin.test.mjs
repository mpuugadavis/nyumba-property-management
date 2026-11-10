import test from 'node:test';
import assert from 'node:assert/strict';
import {Ledger} from '../backend/ledger.mjs';
import {createApp} from '../backend/server.mjs';
test('custom domain and retained Android origin are exact allowlisted origins; foreign and cross-site writes remain blocked',async()=>{
const db=new Ledger(),server=createApp(db,null,{origin:'https://nyumba.dev',env:{ADDITIONAL_APP_ORIGINS:'https://nyumba-rent.mpuugadavis67.workers.dev,https://www.nyumba.dev,http://untrusted.example'}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
try{const call=(origin,extra={})=>fetch('http://127.0.0.1:'+server.address().port+'/api/unknown',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...extra},body:'{}'});
for(const origin of ['https://nyumba.dev','https://www.nyumba.dev','https://nyumba-rent.mpuugadavis67.workers.dev'])assert.equal((await call(origin)).status,401);
for(const origin of ['https://nyumba.dev.evil.example','https://evil.example','http://untrusted.example'])assert.equal((await call(origin)).status,403);
assert.equal((await call('https://nyumba.dev',{'sec-fetch-site':'cross-site'})).status,403);
}finally{await new Promise(r=>server.close(r));db.db.close();}
});
