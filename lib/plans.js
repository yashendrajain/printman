const {randomUUID}=require('node:crypto');
const {bounded}=require('./runtime');
const cutoff=Date.parse('2026-12-31T00:00:00+05:30');
const prices={1:2500,2:4500,3:6000};
function available(s,now=Date.now()){
  if(!s||s.active===false)return false;
  if(!s.plan_kind||s.plan_kind==='existing')return true;
  return ['trial','paid'].includes(s.plan_kind)&&Date.parse(s.plan_until)>now;
}
function membership(s,user={}){
  const now=Date.now();
  return {kind:s.plan_kind||'existing',years:s.plan_years,until:s.plan_until,serverTime:now,
    firstOpen:user.first_open||new Date(now).toISOString(),alertEmail:user.alert_email||'',id:s.id,
    emailReady:!!(process.env.RESEND_API_KEY&&process.env.PRINTMAN_FROM&&process.env.APP_ORIGIN)};
}
function contact(term){
  if(!Object.hasOwn(prices,term))return null;
  const msg='Hello Printman! I want to purchase the '+term+'-year plan for ₹'+prices[term].toLocaleString('en-IN')+'. Please share the payment and activation details.';
  return 'https://wa.me/919057586460?text='+encodeURIComponent(msg);
}
async function deliver(job){
  const clean=v=>String(v||'').replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,80);
  const text=['Hello '+clean(job.shop)+',','','You received a new print order from '+(clean(job.customer)||'a customer')+'.',
    'Order #'+job.order_no+' · ₹'+Number(job.total).toFixed(2),'','Check payment and print settings in your dashboard. This email does not confirm payment.',
    process.env.APP_ORIGIN+'/admin.html','','Uploaded files expire 15 minutes after upload.','Printman'].join('\n');
  const response=await bounded('https://api.resend.com/emails',{method:'POST',
    headers:{Authorization:'Bearer '+process.env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':'printman-'+job.order_no+'-'+require('node:crypto').createHash('sha256').update(process.env.SUPABASE_URL).digest('hex').slice(0,16)},
    body:JSON.stringify({from:process.env.PRINTMAN_FROM,to:[job.recipient],subject:'New print order #'+job.order_no,text})},4500);
  return response.ok&&!!(await response.json()).id;
}
function routes(app,{sb,auth,h,bad,ok,createClient,hashPassword,issue,same}){
  async function verify(email,code){
    if(!process.env.SUPABASE_ANON_KEY)throw bad('Email verification is not configured.',503);
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>200)throw bad('Enter a valid email address.');
    const client=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_ANON_KEY,{global:{fetch:bounded},auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
    if(!code){
      const {error}=await client.auth.signInWithOtp({email,options:{shouldCreateUser:true}});
      if(error)throw bad('Could not send the code. Check your email settings or retry later.',429);
      return false;
    }
    if(!/^\d{6,10}$/.test(code))throw bad('Enter your email verification code.');
    const {data,error}=await client.auth.verifyOtp({email,token:code,type:'email'});
    if(error||data?.user?.email?.toLowerCase()!==email)throw bad('Invalid or expired email code.');
    await client.auth.signOut({scope:'local'});
    return true;
  }
  app.get('/api/plans/:term', (q,r)=>{
    const destination=contact(q.params.term);
    if(!destination)return r.status(404).end();
    r.redirect(302,destination);
  });
  app.post('/api/auth/signup',h(async(q,r)=>{
    const email=String(q.body?.email||'').trim().toLowerCase(),password=String(q.body?.password||'');
    if(Date.now()>=cutoff)throw bad('The trial has ended. Choose a plan to request an account.',402);
    if(password.length<10||password.length>128||email==='demo@printman.in')throw bad('Use your email and a password of 10–128 characters.');
    if(!await verify(email,String(q.body.code||'').trim()))return r.json({otp:true});
    if(Date.now()>=cutoff)throw bad('Trial ended.',402);
    const result=await sb.rpc('pm_shop',{code:'shop-'+randomUUID().slice(0,12),title:'New Print Shop',login:email,pwh:hashPassword(password)}).single();
    if(result.error?.code==='23505')throw bad('Account already exists. Please sign in.',409);
    const shop=ok(result);
    const user=ok(await sb.from('shop_users').update({alert_email:email}).eq('shop_id',shop.id).eq('email',email).select('*').single());
    await issue(r,user,shop);
  }));
  app.post('/api/saas/alerts',auth,h(async(q,r)=>{
    if(q.auth.role!=='owner')throw bad('Owner only.',403);
    const email=q.body.disable===true?null:String(q.body.email||'').trim().toLowerCase();
    if(email!==null&&!await verify(email,String(q.body.code||'').trim()))return r.json({otp:true});
    ok(await sb.from('shop_users').update({alert_email:email}).eq('id',q.auth.uid).eq('shop_id',q.auth.sid).select('id').single());
    r.json({alertEmail:email||''});
  }));
  app.post('/api/order-mail',h(async(q,r)=>{
    const key=process.env.CRON_SECRET;
    if(!key||key.length<32||!same(q.get('authorization'),'Bearer '+key))throw bad('Unauthorized.',401);
    if(!membership({}).emailReady)throw bad('Configure the email sender.',503);
    const jobs=ok(await sb.rpc('pm_take_mail'));let sent=0;
    for(const job of jobs){
      let delivered=false;
      try{delivered=await deliver(job)}catch{}
      const change=delivered?{sent_at:new Date().toISOString(),last_error:null}:{last_error:'Provider rejected or timed out'};
      ok(await sb.from('pm_mail').update(change).eq('order_no',job.order_no).eq('lease',job.lease));
      if(delivered)sent++;
      if(jobs.length>1)await new Promise(resolve=>setTimeout(resolve,550));
    }
    r.json({sent,failed:jobs.length-sent});
  }));
}
module.exports={available,membership,routes,contact,deliver};
