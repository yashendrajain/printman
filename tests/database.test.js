const {test}=require('node:test');
const assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite');
const fs=require('node:fs');

test('repeatable migration, customer totals, tenant pagination, expiry and rollback',async t=>{
  const db=new PGlite();
  t.after(()=>db.close());
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema storage;create table storage.objects(name text,bucket_id text,created_at timestamptz);
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit int,allowed_mime_types text[]);`);
  const sql=fs.readFileSync('setup.sql','utf8').replace('create extension if not exists pgcrypto;','');
  await db.exec(sql);await db.exec(sql);
  await db.exec(`select pm_shop('abc','One','a@example.org','dummy');
    select pm_shop('other','Two','b@example.org','dummy');
    insert into orders(shop_id,name,phone,total,items) select id,'Test','123',10,'[{"pages":2,"copies":3}]'
    from shops cross join generate_series(1,27) where slug='abc';
    insert into storage.objects values('old','prints',now()-interval '16 minutes'),
    ('new','prints',now()-interval '14 minutes'),('other','another',now()-interval '1 day');`);
  await assert.rejects(db.exec("select pm_shop('duplicate','Three','a@example.org','dummy')"));
  const rows=(await db.query("select slug,pm_stats(id) stats,pm_page(id,'customers','Test',0) customers,pm_page(id,'orders','',25) orders from shops order by slug")).rows;
  assert.equal(rows.length,2);assert.equal(rows[0].stats.pagesMonth,162);
  assert.equal(rows[0].customers[0].orders_count,27);assert.equal(rows[0].orders.length,2);
  assert.equal(rows[1].stats.dues,0);assert.equal(rows[1].customers.length,0);
  await db.exec(`insert into orders(shop_id,name,phone,items,total,paid,paid_at,direct_cost,manual,payment_method,status)
    select id,'Walk-in','','[{"pages":0,"copies":1}]',54,true,now(),12,true,'cash','Delivered' from shops where slug='abc';
    insert into expenses(shop_id,note,amount) select id,'Power',10 from shops where slug='abc';
    update shops set name='New name',costs='{"black":55}' where slug='abc';`);
  const stats=(await db.query("select pm_stats(id) s,pm_queue(id) q,pm_ahead(id,9999) n from shops where slug='abc'")).rows[0];
  const report=(await db.query("select pm_report(id,'day') report from shops where slug='abc'")).rows[0].report;
  assert.equal(report.direct,12);assert.equal(report.cash,54);assert.equal(report.average,54);assert.equal(report.count,1);
  assert.equal(stats.s.cash,54);assert.equal(stats.s.manual,54);
  assert.equal(stats.s.inc-stats.s.direct-stats.s.exp,32);
  assert.equal(stats.s.customers,1);assert.equal(stats.q.length,27);
  assert.equal(Number(stats.n),27);assert.equal(stats.q[0].phone,undefined);
  assert.equal((await db.query("select seller->>'name' shop from orders where manual")).rows[0].shop,'One');
  assert.deepEqual((await db.query('select * from pm_expired()')).rows,[{name:'old'}]);
});
