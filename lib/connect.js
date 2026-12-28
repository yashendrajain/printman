'use strict';
const {randomBytes,createHash}=require('node:crypto');
const digest=v=>createHash('sha256').update(v).digest('hex');
const secret=()=>randomBytes(32).toString('hex');
function device(s){
  return {paired:!!s.device_hash,enabled:!!s.auto_enabled,name:s.device_name,seen:s.device_seen,ready:!!s.device_ready};
}
function routes(app,{auth,sb,h,bad,ok,files,uuid}){
  app.post('/api/saas/printer',auth,h(async(q,r)=>{
    if(q.auth.role!=='owner')throw bad('Owner only',403);
    const {action,no}=q.body;
    let patch,code;
    if(action==='check')return r.json({device:device(q.auth.shop)});
    if(action==='code'){
      code=secret();patch={pairing_hash:digest(code),pairing_until:new Date(Date.now()+300000).toISOString()};
    }else if(action==='remove'){
      patch={auto_enabled:false,device_hash:null,device_name:null,device_seen:null,device_ready:false,pairing_hash:null,pairing_until:null};
    }else if(action==='pause'||action==='enable'){
      patch={auto_enabled:action==='enable'};
    }else if(action==='manual'&&Number.isSafeInteger(no)){
      // The compare-and-set cannot take a job away after the agent started sending it.
      const row=ok(await sb.from('orders').update({auto_state:'review',auto_ticket:null})
        .eq('shop_id',q.auth.sid).eq('no',no).in('auto_state',['preparing','queued']).select('no').maybeSingle());
      if(!row)throw bad('Job changed. Refresh before printing.',409);
      return r.json({ok:true});
    }else throw bad('Invalid action.');
    let write=sb.from('shops').update(patch).eq('id',q.auth.sid);
    if(action==='enable')write=write.not('device_hash','is',null);
    const shop=ok(await write.select('*').maybeSingle());
    if(!shop)throw bad('Pair a computer first.',409);
    r.json({device:device(shop),code});
  }));
  app.post('/api/connect/pair',h(async(q,r)=>{
    const {code,platform}=q.body;
    if(typeof code!=='string'||!/^([a-f0-9]{64})$/.test(code))throw bad('Invalid pairing code.',400);
    const token=secret();
    const shop=ok(await sb.from('shops').update({device_hash:digest(token),pairing_hash:null,pairing_until:null,
      device_name:platform==='darwin'?'Mac':'Windows',device_seen:null,device_ready:false,auto_enabled:false})
      .eq('active',true).or('plan_kind.eq.existing,plan_until.gt.'+new Date().toISOString()).eq('pairing_hash',digest(code)).gt('pairing_until',new Date().toISOString()).select('name').maybeSingle());
    if(!shop)throw bad('Code expired or already used.',403);
    r.json({token,name:shop.name});
  }));
  app.post('/api/connect/job',h(async(q,r)=>{
    const bearer=q.get('authorization')?.match(/^Bearer ([a-f0-9]{64})$/);
    if(!bearer)throw bad('Pair this computer.',401);
    const {action,ticket,ready}=q.body;
    if(!['poll','start','submitted','review'].includes(action)||(action!=='poll'&&!uuid.test(ticket)))throw bad('Invalid request.');
    const result=ok(await sb.rpc('pm_connect',{digest_in:digest(bearer[1]),action_in:action,
      ticket_in:action==='poll'?null:ticket,ready_in:ready===true}));
    if(!result)throw bad('Pair this computer again.',403);
    if(!result.items)return r.json(result);
    const {sid,items,expires,no}=result;
    const ttl=Math.min(90,Math.floor((Date.parse(expires)-Date.now())/1000));
    if(!(ttl>0)||items.some(i=>!uuid.test(i.id)))throw bad('Job unavailable.',409);
    const urls=ok(await files().createSignedUrls(items.map(i=>sid+'/'+i.id),ttl));
    const docs=items.map(({color,copies,size,duplex,land,type,pageFrom,pageTo,pages,bind},i)=>({
      color,copies,size,duplex,land,type,pageFrom,pageTo,pages,bind,url:urls[i]?.signedUrl||''
    }));
    r.json({ticket:result.ticket,enabled:true,no,expires,docs});
  }));
}
module.exports={device,routes};
