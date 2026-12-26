const {randomUUID,createHash}=require('node:crypto');
const {brotliCompress,constants}=require('node:zlib');
const {UPSTASH_REDIS_REST_URL:url,UPSTASH_REDIS_REST_TOKEN:token}=process.env;
const circuits=new Map(), counters=new Map(), timings=[];
async function bounded(input, options={}, ms=10000) {
  const host=new URL(input.url||input).host;
  const state=circuits.get(host)||{fails:0,until:0};
  if(state.until>Date.now()) throw Error('Upstream temporarily unavailable');
  try {
    const signal=AbortSignal.timeout(ms);
    const r=await fetch(input,{...options,signal:options.signal?AbortSignal.any([signal,options.signal]):signal});
    if(r.status<500){circuits.delete(host);return r}
    throw Error('Upstream unavailable');
  } catch(e) {
    if(++state.fails>=5){state.until=Date.now()+15000;state.fails=0}
    circuits.set(host,state);throw e;
  }
}
async function redis(...cmd){
  if(!url||!token)return;
  try{
    const r=await bounded(url,{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(cmd)},700);
    if(r.ok)return (await r.json()).result;
  }catch{}
}
async function cached(key,make){
  const hit=await redis('GET','pm:'+key);
  if(hit)try{return JSON.parse(hit)}catch{}
  const value=await make();
  await redis('SET','pm:'+key,JSON.stringify(value),'EX',30);
  return value;
}
async function middleware(req,res,next){
  const id=randomUUID(),start=performance.now();
  res.set({'X-Request-Id':id,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});
  res.on('finish',()=>{
    const ms=Math.round(performance.now()-start);
    timings.push(ms);if(timings.length>256)timings.shift();
    const p95=[...timings].sort((a,b)=>a-b)[Math.ceil(.95*timings.length)-1];
    console.log(JSON.stringify({id,method:req.method,route:req.route?.path||'middleware',status:res.statusCode,ms,p95,slow:p95>1500}));
  });
  res.vary('Accept-Encoding');
  if(req.acceptsEncodings('br','identity')==='br'){
    const send=res.send.bind(res);
    res.send=body=>{
      if(typeof body!=='string'||body.length<1500)return send(body);
      brotliCompress(body,{params:{[constants.BROTLI_PARAM_QUALITY]:3}},(e,b)=>{
        if(e)return send(body);
        res.vary('Accept-Encoding').set('Content-Encoding','br');send(b);
      });return res;
    };
  }
  if(req.method!=='GET'&&req.get('origin')&&process.env.APP_ORIGIN&&req.get('origin')!==process.env.APP_ORIGIN&&!req.path.startsWith('/webhooks/'))return res.status(403).json({error:'Invalid origin.'});
  if(req.method!=='GET' && !req.is('application/json'))return res.status(415).json({error:'Use JSON.'});
  if(req.get('sec-fetch-site')==='cross-site' && !req.path.startsWith('/webhooks/'))return res.status(403).json({error:'Cross-site request blocked.'});
  if(req.path==='/cleanup')return next();
  const group=/^\/(auth|super)\//i.test(req.path)?'login':req.method==='GET'?'read':'write';
  const ip=process.env.VERCEL?req.get('x-vercel-forwarded-for')||req.ip:req.ip;
  const key='pm:'+group+':'+Math.floor(Date.now()/60000)+':'+createHash('sha256').update(ip).digest('hex');
  let n=await redis('EVAL',"local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],65) end; return n",1,key);
  if(typeof n!=='number'){
    if(counters.size>10000)counters.delete(counters.keys().next().value);
    n=(counters.get(key)||0)+1;counters.set(key,n);
  }
  if(n>{login:10,read:240,write:75}[group])return res.status(429).set('Retry-After','60').json({error:'Too many requests. Retry in a minute.'});
  next();
}
module.exports={bounded,middleware,cached};
