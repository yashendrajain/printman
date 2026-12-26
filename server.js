const express=require('express');
const app=require('./api');
app.use((q,r,next)=>{for(const {key,value} of require('./vercel.json').headers[0].headers)r.set(key,value);next()});
app.get('/healthz',(_,r)=>r.sendStatus(200));
app.use(express.static('public',{dotfiles:'deny'}));
const server=app.listen(Number(process.env.PORT||3000),'0.0.0.0');
process.on('SIGTERM',()=>server.close());
