// k6, localhost disposable demo only. Use a pre-authenticated token per virtual user.
import http from 'k6/http';
import { check, fail } from 'k6';
import { SharedArray } from 'k6/data';
const tokens = new SharedArray('demo sessions',()=>JSON.parse(open(__ENV.TOKENS_FILE)));
const base='http://127.0.0.1:8000/api/v1';
const vus=Number(__ENV.USERS||5);
if(tokens.length<vus)throw Error('Provide one funded demo account per virtual user');
export const options={scenarios:{orders:{executor:'constant-arrival-rate',rate:Number(__ENV.RATE||1),timeUnit:'1s',duration:__ENV.DURATION||'30s',preAllocatedVUs:vus}},summaryTrendStats:['avg','p(50)','p(95)','p(99)'], thresholds:{checks:['rate==1'],dropped_iterations:['count==0']}};
export function setup(){
 if(__ENV.ALLOW_DEMO!=='true'||http.get(base+'/payment',{headers:{Authorization:'Bearer '+tokens[0]}}).json('demo')!==true)fail('Requires disposable demo');
 return Date.now()
}
export default function(run){
 const headers={Authorization:'Bearer '+tokens[__VU-1],'Content-Type':'application/json','Idempotency-Key':'bench-'+run+'-'+__VU+'-'+__ITER}
 const symbols=(__ENV.SYMBOLS||'NOVA').split(',')
 const order={stock_symbol:symbols[(__VU+__ITER)%symbols.length],quantity:1,order_mode:'limit',order_type:'buy',price:0.01}
 const created=http.post(base+'/order/place-order',JSON.stringify(order),{headers,tags:{name:'place'}})
 if(!check(created,{accepted:r=>r.status===201}))return
 const cancel=http.post(base+'/order/'+created.json('order.order_id')+'/cancel',null,{headers,tags:{name:'cancel'}})
 check(cancel,{cancelled:r=>r.status===200})
}
