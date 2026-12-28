const {test}=require('node:test');
const assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite');
const fs=require('node:fs');

test('trial expiry, email leasing and paid renewals',async t=>{
  const db=new PGlite();
  t.after(()=>db.close());
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema storage;create table storage.objects(name text,bucket_id text,created_at timestamptz);
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit int,allowed_mime_types text[]);`);
  const sql=fs.readFileSync('setup.sql','utf8').replace('create extension if not exists pgcrypto;','');
  await db.exec(sql);await db.exec(sql);
  await db.exec(`select pm_shop('aaa','A','a@example.org','pw');
    select pm_shop('bbb','B','b@example.org','pw');
    update shops set plan_kind='trial',plan_until=now()+interval '1 hour';
    update shop_users set alert_email=email;
    insert into orders(shop_id,name,phone,total,items) select id,'Test','123',10,jsonb_build_array(jsonb_build_object('pages',2,'copies',1,'uploadedAt',floor(extract(epoch from now())*1000))) from shops where slug='aaa';
    insert into orders(shop_id,name,phone,total,items,manual) select id,'Manual','123',10,'[]',true from shops where slug='bbb';`);
  const query=async sql=>(await db.query(sql)).rows;
  const jobs=await query('select * from pm_take_mail()');
  assert.equal(jobs.length,1);assert.equal(jobs[0].recipient,'a@example.org');
  assert.equal((await query('select * from pm_take_mail()')).length,0);
  const activate="select pm_activate(id,3,'paid-001') as expiry from shops where slug='bbb'";
  const expiry=await query(activate);
  assert.deepEqual(await query(activate),expiry);
  assert.equal((await query("select amount from pm_subscriptions"))[0].amount,6000);
  await assert.rejects(query("select pm_activate(id,1,'paid-001') from shops where slug='aaa'"));
  await db.exec("update shops set plan_until=now()-interval '1 minute' where slug='aaa'");
  assert.equal((await query('select pm_expire_trials() n'))[0].n,1);
  assert.equal((await query('select pm_expire_trials() n'))[0].n,0);
  assert.deepEqual(await query('select email from shop_users'),[{email:'b@example.org'}]);
  assert.equal((await query('select * from orders')).length,2);
});
test('trial boundary and WhatsApp pricing',()=>{
  const {available,contact}=require('../lib/plans');
  const trial={plan_kind:'trial',plan_until:'2026-12-31T00:00:00+05:30'};
  const end=Date.parse('2026-12-30T18:30:00Z');
  assert.equal(available(trial,end-1),true);assert.equal(available(trial,end),false);
  for(const [i,price] of ['2,500','4,500','6,000'].entries()){
    const url=new URL(contact(i+1));assert.equal(url.host,'wa.me');
    assert.ok(url.searchParams.get('text').includes((i+1)+'-year plan for ₹'+price));
  }
  assert.equal(contact('4'),null);
});
