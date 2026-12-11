// Run with Node 24. No project dependencies, network access or live credentials required.
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
const source = path => readFileSync(new URL('../'+path,import.meta.url),'utf8');
const load = async (ts) => import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(ts)).toString('base64'));
const original = globalThis.fetch;
try {
  globalThis.fetch=async()=>{ throw Error("Network disabled"); };
  await load(source('src/lib/voice/play-clip.ts')+'\n'+source('src/lib/voice/single-flight.ts')+'\n'+`import assert from 'node:assert/strict';
class AudioMock extends EventTarget {
  pause(){} removeAttribute(){this.src=''} load(){}
  async play(){ if(this.mode==='reject') throw Error(); if(this.mode==='error')this.dispatchEvent(new Event('error')); else {this.dispatchEvent(new Event('playing'));this.dispatchEvent(new Event('ended'))} }
}
const el=new AudioMock(), cancel={current:null};let count=0;
const run=()=>playClip(el,new Blob(['test'],{type:'audio/wav'}),cancel,async()=>{},()=>{},()=>count++);
for(const mode of ['reject','error','ok','ok']){el.mode=mode; assert.equal(await run(),mode==='ok');assert.equal(cancel.current,null)}
let pending=run();cancel.current();await pending;assert.equal(count,2);
console.log('mock audio passed: rejection, decoder error, repeat x2, cancellation');
const share=singleFlight();let calls=0;const job=async()=>{calls++;await new Promise(r=>setTimeout(r,20));return 1};
for(const fn of [job,()=>share('same',job)]){calls=0;let start=performance.now();await Promise.all(Array.from({length:10},fn));console.log('provider calls',calls,'elapsed ms',Math.round(performance.now()-start))}
assert.equal(calls,1);await assert.rejects(share('bad',async()=>{throw Error()}));assert.equal(await share('bad',job),1);
`);
  await load(source('src/lib/calls/sarvam-agent.ts').replace(/^import (?!.*node:crypto).*\n/gm,'')+'\nconst process={env:{}};\n'+`import assert from 'node:assert/strict';
let row, sent=0;
const env={appUrl:'https://example.invalid'},recordActivity=async()=>{};
const agentCall={count:async()=>0,findFirst:async()=>row,create:async({data})=>row={...data,id:'a'},findUnique:async()=>row,findUniqueOrThrow:async()=>row,updateMany:async({data})=>{if(row.finishedAt)return {count:0};Object.assign(row,data);return {count:1}}};
const getDb=()=>({agentCall,$transaction:async fn=>fn({agentCall})});
for(let k of ['ORG_ID','WORKSPACE_ID','CONNECTION_ID','AGENT_PHONE_NUMBER','AGENT_API_KEY'])process.env['SARVAM_'+k]='mock';
globalThis.fetch=async(url,options)=>{
sent++;let body=JSON.parse(options.body);let app=body.app_config;
assert.equal(app.app_version,4);assert.equal(app.app_id,'Conversatio-a91caafa-adee');
assert.match(app.agent_variables.task,/Never accept charges/);
assert.match(app.app_overrides.initial_bot_message,/AI personal assistant/);
const t=new URL(body.webhook_config.url).searchParams.get('t');
assert.equal(await recordResult('a','bad',{status:'busy'}),false);
assert.equal(await recordResult('a',t,{status:'busy',attempt_id:'abc'}),true);
assert.equal(await recordResult('a',t,{status:'connected',attempt_id:'abc'}),false);
return Response.json({attempt_id:'abc'})};
const input={kind:'business',restaurant:true,to:'9999999999',ownerName:'Test',purpose:'Availability only'};
const out=await placeCall('test',input);assert.equal(out.status,'busy');await assert.rejects(placeCall('test',input),/Already attempted/);assert.equal(sent,1);
console.log('PASS mocked Sarvam v4, AI disclosure, no charges, token, callback replay/race, duplicate');
`);
  await load(source('src/lib/swiggy.ts').replace('import "server-only";','')+'\n'+`import assert from 'node:assert/strict';
let free=true,booked=0,total=120,placed=0,discoveries=0;
globalThis.fetch=async(url,options)=>{
  const body=JSON.parse(options.body);
  if(url.endsWith('/register')) return Response.json({client_id:'mock'});
  if(url.endsWith('/token')) return Response.json({access_token:'fake',expires_in:3600});
  const result=data=>Response.json({id:body.id,jsonrpc:'2.0',result:data});
  if(body.method==='initialize')return result({protocolVersion:body.params.protocolVersion});
  if(body.method==='notifications/initialized')return new Response(null,{status:202});
  if(body.method==='tools/list'){discoveries++;return result({tools:['get_available_slots','book_table','get_addresses','get_food_cart','place_food_order','checkout','get_cart'].map(name=>({name}))})}
  const reply=data=>result({structuredContent:data});
  switch(body.params.name){
  case 'get_available_slots':return reply({restaurantId:'r',restaurantName:'Test',slots:[{displayTime:'7 PM',dateStr:'2027-01-01',availableInventory:5,reservationTime:123,deals:[{slotId:1,itemId:'i',isFree:free}]}]});
  case 'book_table':booked++;return reply({test:true});
  case 'get_addresses': return reply({addresses:[{id:'x',addressLine:'Test street'}]});
  case 'get_food_cart':return reply({addressId:'x',data:{items:[{name:'dosa',quantity:1}],pricing:{to_pay:total}},availablePaymentMethods:['Cash']});
  case 'get_cart':return reply({selectedAddressDetails:{id:'x',address:'Test street'},items:[{itemName:'milk',quantity:1}],cartTotalAmount:'50',availablePaymentMethods:['Cash']});
  case 'checkout':case 'place_food_order':placed++;return reply({test:true});
  default:throw Error();
  }
};
const auth=new URL(await connect('u',null,null)),state=auth.searchParams.get('state');
assert.equal(auth.searchParams.get('code_challenge_method'),'S256');
await assert.rejects(connect('other','code',state));
await connect('u','code',state);
await assert.rejects(connect('u','code',state));
for(const d of ['food','im','scenes','dineout'])await runSwiggy('u',d);
await assert.rejects(runSwiggy('u','food','place_food_order'));
await assert.rejects(runSwiggy('u','im','checkout'));
await assert.rejects(runSwiggy('u','dineout','book_table'));
const old=await review('u','food','x');total++;
await assert.rejects(confirm('u',old.nonce));assert.equal(placed,0);
for(const d of ['food','im']){
 const r=await review('u',d,'x');assert.match(r.summary,/Test street/);
 await assert.rejects(confirm('other',r.nonce));
 await confirm('u',r.nonce);await assert.rejects(confirm('u',r.nonce));
}
const table={restaurantId:'r',date:'2027-01-01',reservationTime:123,slotId:1,itemId:'i',guestCount:2,latitude:12,longitude:77};
await prepareTable('u',table);free=false;await assert.rejects(confirm('u',tableReview('u').nonce));assert.equal(booked,0);
free=true;await prepareTable('u',table);await confirm('u',tableReview('u').nonce);assert.equal(booked,1);
console.log('PASS free booking and changed fee rejection');
assert.equal(discoveries,4);assert.equal(placed,2);console.log('PASS mock OAuth state, discovery x4, checkout bypass, quote change, cross-user, replay, food + IM');
`);
} finally { globalThis.fetch=original; }
