const labels={
 'Secure prints at every stage':['हर कदम पर सुरक्षित प्रिंट','દરેક પગલે સુરક્ષિત પ્રિન્ટ'],
 'Documents':['दस्तावेज़','દસ્તાવેજો'],'Photos':['फ़ोटो','ફોટા'],'Passport photos':['पासपोर्ट फ़ोटो','પાસપોર્ટ ફોટા'],
 'Upload Files':['फ़ाइल अपलोड करें','ફાઇલ અપલોડ કરો'],'Upload Photos':['फ़ोटो अपलोड करें','ફોટા અપલોડ કરો'],
 'Add files':['फ़ाइल जोड़ें','ફાઇલ ઉમેરો'],'Number of copies':['प्रतियों की संख्या','નકલની સંખ્યા'],
 'Choose print color':['प्रिंट का रंग चुनें','પ્રિન્ટનો રંગ પસંદ કરો'],'Coloured':['रंगीन','રંગીન'],'B & W':['श्वेत-श्याम','કાળું-સફેદ'],
 'Choose print orientation':['दिशा चुनें','દિશા પસંદ કરો'],'Portrait':['लंबवत','ઊભું'],'Landscape':['आड़ा','આડું'],
 'Choose print sides':['प्रिंट की तरफ़ चुनें','પ્રિન્ટની બાજુ પસંદ કરો'],'One side':['एक तरफ़','એક બાજુ'],'Both sides':['दोनों तरफ़','બંને બાજુ'],
 'Binding (per copy)':['बाइंडिंग (प्रति कॉपी)','બાઇન્ડિંગ (પ્રતિ નકલ)'],'None':['नहीं','નહીં'],'Staple':['स्टेपल','સ્ટેપલ'],'Spiral':['स्पाइरल','સ્પાઇરલ'],
 'Go to checkout ▸':['आगे बढ़ें ▸','આગળ વધો ▸'],'Checkout':['चेकआउट','ચેકઆઉટ'],'Clear cart':['कार्ट खाली करें','કાર્ટ ખાલી કરો'],
 'Your details':['आपकी जानकारी','તમારી માહિતી'],'Full name':['पूरा नाम','પૂરું નામ'],'Mobile number':['मोबाइल नंबर','મોબાઇલ નંબર'],
 'Ready at counter':['काउंटर पर लें','કાઉન્ટર પરથી લો'],'Choose payment method':['भुगतान का तरीका चुनें','ચુકવણીની રીત પસંદ કરો'],
 'Pay at Counter':['काउंटर पर दें','કાઉન્ટર પર ચૂકવો'],'Place Order ▸':['ऑर्डर दें ▸','ઓર્ડર આપો ▸'],'Proceed to Pay ▸':['भुगतान करें ▸','ચૂકવણી કરો ▸'],
 'Remove':['हटाएँ','દૂર કરો'],'Edit':['बदलें','ફેરફાર'],'Pickup address':['दुकान का पता','દુકાનનું સરનામું'],
 'Start new order':['नया ऑर्डर दें','નવો ઓર્ડર કરો'],'Payment done successfully!':['भुगतान सफल हुआ!','ચુકવણી સફળ થઈ!'],
 'Quick Pickup':['जल्दी पिकअप','ઝડપી પિકઅપ'],'Notify':['सूचित करें','જાણ કરો'],'Pay using':['भुगतान','ચુકવણી'],
 'Single & double side prints':['एक या दोनों तरफ़ प्रिंट','એક કે બંને બાજુ પ્રિન્ટ'],'Paper quality: 70 GSM':['कागज़: 70 GSM','કાગળ: 70 GSM']
};
let lang='en',lastPayload='',requestId='',shown='home',ready=false;
try{lang=localStorage.getItem('pm-language')||'en'}catch{}
function translate(label){return Object.hasOwn(labels,label)?labels[label][{hi:0,gu:1}[lang]]||label:label}
function language(top){
  const l=el('select',null,top,'pm-language');l.setAttribute('aria-label','Language');
  for(const [code,name] of Object.entries({en:'English',hi:'हिन्दी',gu:'ગુજરાતી'}))l.add(new Option(name,code));
  l.value=lang;
  l.onchange=()=>{lang=l.value;try{localStorage.setItem('pm-language',lang)}catch{}draw()};
}
function pickup(parent){
  const address=[S.address,S.city,S.pincode].filter(Boolean).join(', ');
  if(!address)return;
  const a=el('a',translate('Pickup address')+' · '+address,parent,'pm-address');
  a.href='https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(address);
  a.target='_blank';a.rel='noopener noreferrer';
}
function removeItems(i){
  const old=items,previous=view;
  items=i?items.filter(v=>v!==i):[];
  if(!items.length)view='home';
  draw();
  const after=items;
  toast(i?'File removed':'Cart cleared',()=>{
    if(items!==after||sending||location.hash||old.some(x=>x.expiresAt<=Date.now()))return;
    items=old;view=previous;draw();
  });
}
function orderHeaders(body){
  const payload=JSON.stringify(body);
  if(lastPayload!==payload){requestId=crypto.randomUUID();lastPayload=payload}
  return {'Idempotency-Key':requestId};
}
function quick(){
  if(!ready||sending||location.hash||!$('load').hidden)return;
  commands({'Upload files':()=>$('pick').click(),'Upload photos':()=>$('pickPhoto').click(),
    'Shop and language':()=>{view='home';draw()},...(items.length?{'Edit files':()=>{view='edit';draw()},Checkout:()=>{view='pay';draw()}}:{})});
}

function draw(pop=false){
  if(location.hash)return;
  document.documentElement.lang=lang;
  const changed=view!==shown;
  if(changed&&!pop){
    if(view==='home'||(shown==='pay'&&view==='edit'))history.replaceState({view},'');
    else history.pushState({view},'');
  }
  shown=view;
  $('app').classList.toggle('pm-steady',!changed);
  if(changed)animateView(paint);else paint();
}
addEventListener('popstate',e=>{
  tracked='';if(location.hash){track();return}
  clearTimeout(timer);
  view=items.length&&['edit','pay'].includes(e.state?.view)?e.state.view:'home';draw(true);
});
let gatewayOpen=false;
async function checkGateway(k,b){
  if(b)b.disabled=true;
  try{
    const {state}=await api('/track/'+k+'/reconcile',{});
    if(state!=='paid')toast(({failed:'Payment failed. Check your bank before retrying.',pending:'Payment is processing. Do not pay again.',unstarted:'No payment received yet.',review:'Contact the shop to review the payment.'})[state]);
  }catch(e){toast(e.message)}
  finally{if(b)b.disabled=false;tracked='';track()}
}
async function payOnline(k,o,button){
  button.disabled=true;gatewayOpen=true;clearTimeout(timer);
  let finished=false;const done=(check=false)=>{if(finished)return;finished=true;gatewayOpen=false;button.disabled=false;tracked='';if(check)checkGateway(k,button);else track()};
  try{
    if(!window.Razorpay)await new Promise((resolve,reject)=>{
      const script=document.createElement('script');script.src='https://checkout.razorpay.com/v1/checkout.js';
      const timeout=setTimeout(()=>reject(Error('Checkout timed out. Retry.')),12000);
      script.onload=()=>{clearTimeout(timeout);resolve()};script.onerror=()=>reject(Error('Checkout could not load. Retry.'));
      document.head.append(script);
    });
    const config=await api('/track/'+k+'/checkout',{});
    const checkout=new Razorpay({...config,name:o.shop,description:'Print order #'+o.no,theme:{color:'#268018'},
      modal:{ondismiss:()=>done(true)},handler:async result=>{
        try{await api('/track/'+k+'/confirm',result)}catch{return done(true)}
        done();
      }});
    checkout.on('payment.failed',()=>toast('Payment failed. Check the bank response before retrying.'));
    checkout.open();
  }catch(e){toast(e.message);done()}
}
