'use strict';
const APP_VERSION='2.0.2';
const LS='waypoint:v1';            /* same key as v1.x on purpose: dials and checkmarks carry over, and survive a rollback */
/* Seeds for the dials. Declared first: defaults() runs while this file loads. */
const INFL_DEFAULT=2.3;
const HOME_DEFAULT=250000;
const INFL_HOME_DEFAULT=3.5;       /* Dutch house prices have run above general inflation */
const START_MIN=-12;               /* Dec 2026 */
const COST_STALE=365;              /* days. Longer than for yields: exchange rates are live, only local prices age */

/* ---------- helpers ---------- */
const $=s=>document.querySelector(s);
const $$=s=>document.querySelectorAll(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmtE=v=>'€'+Math.round(v).toLocaleString('nl-NL');
const fmtK=v=>'€'+Math.round(v/1000)+'k';
const fmtS=v=>(v<0?'−':'')+fmtE(Math.abs(v));   /* for figures that can go negative */
const cap=t=>t.charAt(0).toUpperCase()+t.slice(1);
const pct=v=>v.toFixed(2)+'%';
const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const dayLabel=iso=>{const d=new Date(iso+'T00:00:00');return d.getDate()+' '+MONTHS[d.getMonth()]+' '+d.getFullYear();};
function toast(msg){const t=$('#toast');t.textContent=msg;t.classList.add('show');clearTimeout(toast._h);toast._h=setTimeout(()=>t.classList.remove('show'),2600);}

/* ---------- state ---------- */
function defaults(){return{plan:{principal:0,floor:0,start:0,end:48,blend:'target3',colMode:'f',anchor:'PH',sleeve:0,customY:3,spend:0,insOn:true,inflEng:INFL_DEFAULT,inflSpend:INFL_DEFAULT,home:HOME_DEFAULT,inflHome:INFL_HOME_DEFAULT},steps:{},ecb:null,fx:null,est:null};}
function hydrate(s){
  const d=defaults(),sp=Object.assign({},s.plan);
  /* plans saved before v1.32 had one `months` dial */
  if(typeof sp.months==='number'&&typeof sp.end!=='number'){sp.end=sp.months;if(typeof sp.start!=='number')sp.start=0;}
  delete sp.months;
  const e=s.est;
  return Object.assign({},d,s,{plan:cleanPlan(sp,d.plan),steps:cleanSteps(s.steps),est:goodEst(e)?cleanEst(e):null});
}
/* Takes only known fields of the right type, inside the range of their dial. Used for saved and for pasted plans. */
function cleanPlan(src,base){
  const p=Object.assign({},base),lim=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
  for(const k in base)if(typeof src[k]===typeof base[k]&&(typeof base[k]!=='number'||isFinite(src[k])))p[k]=src[k];
  p.principal=lim(p.principal,0,800000);p.floor=lim(p.floor,0,p.principal);p.sleeve=Math.max(0,p.sleeve);p.spend=Math.max(0,p.spend);
  p.end=lim(Math.round(p.end/6)*6,6,156);p.start=lim(Math.round(p.start/3)*3,START_MIN,p.end-6);
  if(p.colMode!=='n')p.colMode='f';
  if(p.blend!=='custom'&&!BLENDS.some(b=>b.id===p.blend))p.blend='target3';
  if(!COUNTRIES.some(c=>c.cc===p.anchor&&c.anchor))p.anchor='PH';
  return p;
}
function cleanSteps(o){const r={};if(o&&typeof o==='object')for(const k in o)if(o[k]===true)r[k]=true;return r;}
function goodEst(e){return !!e&&isFinite(e.lo)&&isFinite(e.hi)&&/^\d{4}-\d\d-\d\d$/.test(e.asOf);}
/* opts = ways to leave, each with its own pot and start month. aside = money that exists next to the pot; on = counted in it after all. Both are optional and private: they only ever arrive by pasting. */
function cleanEst(e){
  const num=v=>typeof v==='number'&&isFinite(v)&&v>=0&&v<=1e7,txt=v=>typeof v==='string'?v.slice(0,300):'',arr=v=>Array.isArray(v)?v.slice(0,6):[];
  return{lo:+e.lo,hi:+e.hi,asOf:e.asOf,how:txt(e.how),
    opts:arr(e.opts).filter(o=>o&&num(o.lo)&&num(o.mid)&&num(o.hi)&&isFinite(o.start)).map(o=>({n:txt(o.n),when:txt(o.when),lo:o.lo,mid:o.mid,hi:o.hi,start:Math.round(o.start/3)*3,why:txt(o.why)})),
    aside:arr(e.aside).filter(a=>a&&num(a.v)).map(a=>({n:txt(a.n),v:a.v,on:a.on===true}))};
}
function load(){try{const s=JSON.parse(localStorage.getItem(LS));return s?hydrate(s):defaults();}catch(e){return defaults();}}
function save(){try{localStorage.setItem(LS,JSON.stringify(state));}catch(e){}}
let state=load();
/* what is open on screen; never saved, everything starts collapsed */
const ui={cc:null,book:null,blend:null,mon:null,step:null,settled:false,outs:false,before:null};

/* ---------- live data: ECB deposit rate and exchange rates, once a day ---------- */
const ECB='https://data-api.ecb.europa.eu/service/data/';
const today=()=>new Date().toISOString().slice(0,10);
async function fetchECB(){
  if(state.ecb&&state.ecb.fetched===today())return;
  try{
    const r=await fetch(ECB+'FM/B.U2.EUR.4F.KR.DFR.LEV?format=jsondata&lastNObservations=1',{cache:'no-store'});if(!r.ok)throw 0;
    const j=await r.json(),ser=j.dataSets[0].series,obs=ser[Object.keys(ser)[0]].observations,val=obs[Object.keys(obs).pop()][0];
    if(typeof val==='number'&&val>-1&&val<15){state.ecb={dfr:val,fetched:today()};save();renderAll();}
  }catch(e){/* offline: the stamp stands and the drift line says so */}
}
async function fetchFX(){
  if(state.fx&&state.fx.fetched===today())return;
  try{
    const r=await fetch(ECB+'EXR/D.'+FX.fetch.join('+')+'.EUR.SP00.A?format=jsondata&lastNObservations=1',{cache:'no-store'});if(!r.ok)throw 0;
    const j=await r.json(),dims=j.structure.dimensions.series,pos=dims.findIndex(d=>d.id==='CURRENCY'),ser=j.dataSets[0].series,rates={};
    for(const k in ser){const code=dims[pos].values[+k.split(':')[pos]].id,o=ser[k].observations,v=o[Object.keys(o).pop()][0];
      const ref=FX.stamp[code];if(typeof v==='number'&&ref&&v>ref*0.6&&v<ref*1.6)rates[code]=v;}
    const days=j.structure.dimensions.observation[0].values;
    if(FX.fetch.every(c=>rates[c])){state.fx={rates,asOf:days[days.length-1].id,fetched:today()};save();renderAll();}
  }catch(e){/* offline: stamped rates stand */}
}
/* a cached rate counts as live for 4 days; after that the newer of cache and stamp is used and labelled with its date */
const fresh=x=>!!(x&&x.fetched&&stampAge(x.fetched)<=4);
const usable=(x,asOf)=>!!(x&&x.fetched&&x.fetched>=asOf);
function liveDFR(){const e=state.ecb;return usable(e,ECB_STAMP.asOf)&&typeof e.dfr==='number'?e.dfr:null;}
function driftInfo(){
  const l=liveDFR();
  if(l==null)return{cls:'muted',glyph:'◌',txt:'No live ECB rate right now. Using '+pct(ECB_STAMP.dfr)+' from '+dayLabel(ECB_STAMP.asOf)+'.'};
  const d=Math.round((l-ECB_STAMP.dfr)*100)/100;
  if(!fresh(state.ecb))return{cls:'muted',glyph:'◌',txt:'ECB deposit rate '+pct(l)+', last fetched '+dayLabel(state.ecb.fetched)+'.'};
  if(Math.abs(d)<0.05)return{cls:'ok',glyph:'✓',txt:'ECB deposit rate '+pct(l)+', live. Matches the stamped yields.'};
  return{cls:'warn',glyph:'!',txt:'ECB deposit rate is now '+pct(l)+' ('+(d>0?'+':'−')+Math.abs(d).toFixed(2)+'). The stamped yields are out of date.'};
}
/* units of a currency per €1, today */
function fxNow(code){
  const live=fxLive()?state.fx.rates:{},get=c=>live[c]||FX.stamp[c];
  if(code==='NPR')return get('INR')*1.6;
  if(code==='VND'||code==='GEL')return get('USD');
  return get(code);
}
function fxLive(){return usable(state.fx,DATA_STAMP)&&state.fx.asOf>=FX.stamp.asOf;}
const fxAsOf=()=>fxLive()?state.fx.asOf:FX.stamp.asOf;
/* how much dearer (1.05 = 5%) a place is in euros than when it was priced */
function fxFactor(c){return c.cur?FX.base[c.cur]/fxNow(c.cur):1;}

/* ---------- the maths ---------- */
function instYield(id){const i=INSTRUMENTS[id];return i.live&&liveDFR()!=null?Math.round((liveDFR()+MMF_SPREAD)*100)/100:i.yld;}
function blendYield(mix){let y=0;for(const k in mix)y+=mix[k]*instYield(k);return Math.round(y*10000)/10000;}
/* The monthly amount that brings the pot exactly to the floor after n months, earning y on what is left. */
function monthlyBudget(P,F,yPct,n){const i=yPct/100/12;if(i<=0)return(P-F)/n;const g=Math.pow(1+i,n);return(P*g-F)*i/(g-1);}
function currentBlend(){return BLENDS.find(b=>b.id===state.plan.blend)||BLENDS[1];}
function clampNum(v,lo,hi,dflt){v=+v;return isFinite(v)?Math.min(hi,Math.max(lo,Math.round(v*100)/100)):dflt;}
const custY=()=>clampNum(state.plan.customY,0,12,0);
const inflEng=()=>clampNum(state.plan.inflEng,0,20,INFL_DEFAULT);
const inflSpend=()=>clampNum(state.plan.inflSpend,0,20,INFL_DEFAULT);
const inflHome=()=>clampNum(state.plan.inflHome,0,20,INFL_HOME_DEFAULT);
function homeToday(){const v=+state.plan.home;return isFinite(v)?Math.max(0,Math.round(v)):HOME_DEFAULT;}
function currentYield(){return state.plan.blend==='custom'?custY():blendYield(currentBlend().mix);}
function horizon(p){return Math.max(6,p.end-p.start);}
function engineNumbers(){const p=state.plan,y=currentYield(),w=monthlyBudget(p.principal,p.floor,y,horizon(p)),ym=p.principal*y/100/12;return{y,w,yieldMo:ym,draw:Math.max(0,w-ym)};}
/* How firm a mix is over your own dates: the share of its yield-months that is fixed on day one, and the income if everything that
   matures earlier were reinvested at only 1%. */
const LOW_RATE=1;
function firmness(mix){
  const p=state.plan,n=horizon(p);let lock=0,eff=0,dur=0;
  for(const k in mix){const i=INSTRUMENTS[k],mo=i.mat!=null?i.mat-p.start:(i.roll||0),f=Math.min(1,Math.max(0,mo/n));
    lock+=mix[k]*f;eff+=mix[k]*(f*instYield(k)+(1-f)*Math.min(LOW_RATE,instYield(k)));dur+=mix[k]*i.dur;}
  return{lock,low:monthlyBudget(p.principal,p.floor,eff,n),dur};
}
function firmLine(mix){const f=firmness(mix);return Math.round(f.lock*100)+'% of the yield is fixed on day one · '+fmtE(f.low)+'/mo if everything that matures is reinvested at '+LOW_RATE+'% · duration '+f.dur.toFixed(1)+'y';}

/* ---------- calendar: month index 0 = Dec 2027, 1 = Jan 2028 ---------- */
function endLabel(mo){const i=mo-1;return MONTHS[((i%12)+12)%12]+' '+(2028+Math.floor(i/12));}
function monthsToAnchor(d){const n=(d instanceof Date&&!isNaN(d))?d:new Date(),m=(2027-n.getFullYear())*12+(11-n.getMonth());return Math.min(18,Math.max(-240,m));}
function realYrs(end){return(monthsToAnchor()+end)/12;}   /* today → plan end. Every “in today’s euros” figure uses this one. */
function startMin(){const p=state.plan;return Math.min(p.start,p.end-6,Math.max(START_MIN,Math.ceil(-monthsToAnchor()/3)*3));}
function startOfDay(d){const x=new Date(d);x.setHours(0,0,0,0);return x;}
function daysTo(d){return Math.round((startOfDay(d)-startOfDay(new Date()))/864e5);}
function nextPrinsjesdag(now){const n=startOfDay(now||new Date());for(let y=n.getFullYear();;y++){const off=(2-new Date(y,8,1).getDay()+7)%7,p=new Date(y,8,15+off);if(p>=n)return p;}}
function nextDue(list,now){const n=startOfDay(now||new Date());for(const s of list){const d=new Date(s+'T00:00:00');if(d>=n)return{due:d,out:false};}return{due:new Date(list[list.length-1]+'T00:00:00'),out:true};}
function stampAge(iso){return Math.floor((Date.now()-new Date(iso+'T00:00:00'))/864e5);}

/* ---------- text with live figures ----------
   {cash} {zero} {p30} {p31} {s:id} read one mix (b, default: the one you hold). {cash:id} {loan:id} name a mix. {m} = your monthly budget. */
function share(mix,ids){let x=0;for(const k of ids)x+=mix[k]||0;return x;}
function money(x){const P=state.plan.principal;return P>0?'≈'+fmtK(P*x):Math.round(x*100)+'%';}
const CASH=['mmf','govt'],ZERO=['mmf','govt','schatz'],IB=['ib29','ib30','ib31'];
function fill(s,b){
  const unknown=!b&&state.plan.blend==='custom';            /* a typed yield has no parts to name */
  return String(s).replace(/\{(\w+)(?::(\w+))?\}/g,(all,k,a)=>{
    if(k==='m')return fmtE(engineNumbers().w);
    if(k==='p')return fmtK(state.plan.principal);
    if(k==='b3')return fmtE(Math.round(state.plan.principal*0.0638*0.36/120)*10);   /* 2027 deemed return on investments × rate, per month */
    if(unknown&&(k==='s'||!a))return 'part of the pot';
    const mixOf=id=>(BLENDS.find(x=>x.id===id)||currentBlend()).mix,mix=(b||currentBlend()).mix;
    if(k==='cash')return money(share(a?mixOf(a):mix,CASH));
    if(k==='loan')return money(0.4*share(mixOf(a),IB));
    if(k==='zero')return money(share(mix,ZERO));
    if(k==='p30')return money(share(mix,ZERO.concat('ib29')));
    if(k==='p31')return money(share(mix,ZERO.concat('ib29','ib30')));
    if(k==='s')return money(mix[a]||0);
    return all;
  });
}

/* ---------- checks built on the plan ---------- */
function verdict(budget,req){const m=budget-req;
  if(m>=0)return{cls:'ok',glyph:'✓',word:'funded',m};
  if(m>=-0.1*req)return{cls:'warn',glyph:'!',word:'tight',m};
  return{cls:'bad',glyph:'✕',word:'short',m};}
const signed=m=>(m>=0?'+':'−')+fmtE(Math.abs(m));
function homeAt(end){return homeToday()*Math.pow(1+inflHome()/100,realYrs(end));}
function floorCheck(floor,end){
  if(floor<=0)return{html:'Set the start principal and the floor to see whether the floor still buys a home.'};
  const real=floor/Math.pow(1+inflEng()/100,realYrs(end)),target=homeAt(end),gap=floor-target,neg=gap<0;
  return{real,target,gap,html:'You end <b class="fig">'+endLabel(end)+'</b> with <b class="fig">'+fmtE(floor)+'</b> (<b class="fig dim">'+fmtE(real)+'</b> in today’s money at '+inflEng()+'% a year). A home that costs <b class="fig dim">'+fmtE(homeToday())+'</b> today costs about <b class="fig">'+fmtE(target)+'</b> by then at '+inflHome()+'% a year: <span class="gapchip '+(neg?'neg':'pos')+'">'+(neg?'▼ −':'▲ +')+fmtE(Math.abs(gap))+'</span>'};
}
function surplusProj(S){
  const p=state.plan,y=currentYield(),i=y/100/12,n=horizon(p),infl=inflSpend(),g=Math.pow(1+i,n),end=i>0?p.principal*g-S*(g-1)/i:p.principal-S*n;
  return{y,end,infl,real:end/Math.pow(1+infl/100,realYrs(p.end)),keep:Math.max(0,p.principal*(y-infl)/100/12)};
}

/* ---------- cost of a country, in today’s euros ---------- */
function baseCost(c){return c.col.colAnchor||!c.places?c.col.f:c.places.reduce((a,p)=>a+p.f,0)/c.places.length;}
const insOnState=()=>state.plan.insOn!==false;
const insAmt=()=>insOnState()?INSURANCE:0;
const visaOf=c=>c.visa||0;
function costF(c,f){return Math.round(f*fxFactor(c))+visaOf(c);}          /* living costs follow the exchange rate; visa is a flat estimate */
function colOf(c){return costF(c,state.plan.colMode==='f'?baseCost(c):c.col.n);}
function reqFor(c){return colOf(c)+insAmt();}
function anchorC(){return COUNTRIES.find(c=>c.cc===state.plan.anchor&&c.anchor)||COUNTRIES[0];}

/* ---------- shared bits of markup ---------- */
function secDiv(n,name,sub){return '<div class="secdiv"><span class="secn">'+n+'</span><b>'+name+'</b><span class="secsub">'+esc(sub)+'</span></div>';}
function chip(cls,glyph,txt){return '<span class="chip '+cls+'"><b>'+glyph+'</b> '+esc(txt)+'</span>';}
const kv=(k,v)=>v?'<div class="kv"><span>'+esc(k)+'</span>'+esc(v)+'</div>':'';
const mark=(cls,t)=>'<span class="vmark '+cls+'">'+t+'</span>';
const poolmark=()=>mark('pool','★ pool+gym'),mixmark=()=>mark('mix','◆ little beef'),estmark=()=>mark('est','◌ guide estimate');
function numRow(label,sub,id,val,attrs,pre,post){return '<div class="instog"><span class="instog-lbl">'+label+' <span class="sub">'+sub+'</span></span><span class="cywrap">'+(pre||'')+'<input type="number" id="'+id+'" aria-label="'+label+'" class="cyin" '+attrs+' value="'+val+'">'+(post||'')+'</span></div>';}
function expander(attr,key,open,head,body){   /* one tappable row with a + / − */
  return '<div class="brow mrow'+(open?' open':'')+'" role="button" tabindex="0" aria-expanded="'+open+'" data-'+attr+'="'+esc(key)+'">'+head+(open?'<div class="bdet">'+body+'</div>':'')+'</div><span class="sub mtog" aria-hidden="true">'+(open?'−':'+')+'</span></div>';
}
/* tap or Enter/Space on a row. A tap inside text that is already open does nothing, so it can be selected. */
function onTap(sel,fn){$$(sel).forEach((el,i)=>{el.onclick=e=>{if(!e.target.closest('.bdet,.dep'))fn(el);};el.onkeydown=e=>{if(e.target===el&&(e.key==='Enter'||e.key===' ')){e.preventDefault();fn(el);const again=$$(sel)[i];if(again)again.focus({preventScroll:true});}};});}

/* ---------- NEXT UP ---------- */
function agendaItems(){
  const out=[];
  for(const m of MONITORS){
    if(m.step&&state.steps[m.step])continue;                 /* its Path step is ticked: nothing left to watch */
    if(m.prinsjesdag)out.push({m,due:nextPrinsjesdag()});
    else if(m.dues){const r=nextDue(m.dues);out.push({m,due:r.due,out:r.out});}
    else if(m.due)out.push({m,due:new Date(m.due+'T00:00:00')});
    else out.push({m,due:null});
  }
  return out.sort((a,b)=>(a.due?a.due.getTime():Infinity)-(b.due?b.due.getTime():Infinity)||0);
}
function dueChip(due){if(!due)return chip('muted','◌','watch');const n=daysTo(due);
  if(n<0)return chip('bad','✕','overdue');if(n===0)return chip('warn','!','today');if(n<=60)return chip('warn','!',n+'d');
  return chip('muted','◌',MONTHS[due.getMonth()]+' '+due.getFullYear());}
function openSteps(){return PATH.flatMap(ph=>ph.steps.map(s=>({ph,s}))).filter(x=>!state.steps[x.s.id]);}
function renderNow(){
  const p=state.plan,n=monthsToAnchor()+p.start,next=agendaItems().find(i=>i.due),steps=openSteps().slice(0,3);
  let h='<div class="card now"><div class="lbl">Next up</div><div class="nowline">Plan starts <b>'+endLabel(p.start)+'</b>'+(n>0?' · in '+n+' month'+(n===1?'':'s'):n===0?' · this month':'')+'</div>';
  if(next)h+='<div class="nowrow" role="button" tabindex="0" data-gomon="'+next.m.k+'">'+dueChip(next.due)+'<span>'+esc(next.m.t)+'</span></div>';
  for(const x of steps)h+='<div class="nowrow" role="button" tabindex="0" data-gostep="'+x.s.id+'">'+(x.s.when?'<span class="when">'+esc(x.s.when)+'</span>':'')+'<span>'+esc(x.s.t)+'</span></div>';
  $('#view-now').innerHTML=h+'</div>';
  onTap('#view-now [data-gomon]',el=>{ui.mon=el.dataset.gomon;renderPath();jump('[data-mon="'+ui.mon+'"]');});
  onTap('#view-now [data-gostep]',el=>{ui.step=el.dataset.gostep;renderPath();jump('[data-why="'+ui.step+'"]');});
}
function jump(sel){const el=$(sel);if(el)el.scrollIntoView({behavior:'smooth',block:'center'});}

/* ---------- ENGINE ---------- */
function slider(label,id,valId,val,min,max,step,v,extra){return '<div class="slrow"><div class="slhead"><label for="'+id+'">'+label+'</label><span class="num" id="'+valId+'">'+val+'</span></div><input type="range" id="'+id+'" min="'+min+'" max="'+max+'" step="'+step+'" value="'+v+'">'+(extra||'')+'</div>';}
function estLine(){const e=state.est;return e&&e.lo&&e.hi?'<div class="sub" id="prEst">Departure estimate of '+dayLabel(e.asOf)+': '+fmtK(e.lo)+'–'+fmtK(e.hi)+', without crypto'+(e.how?' · '+esc(e.how):'')+'</div>':'';}
/* ---------- two ways to leave: shown only when the private estimate holds them ---------- */
const GAP=()=>Math.max(0,state.plan.principal-state.plan.floor);
const asideIn=()=>((state.est&&state.est.aside)||[]).reduce((a,x)=>a+(x.on?x.v:0),0);
/* rounded down to the dial step, so a way never promises more than the sum behind it */
function wayPlan(o){const p=state.plan,pr=Math.min(800000,Math.floor((o.mid+asideIn())/5000)*5000);return{principal:pr,floor:Math.max(0,pr-GAP()),start:Math.max(START_MIN,Math.min(p.end-6,o.start))};}
const wayOn=w=>['principal','floor','start'].every(k=>state.plan[k]===w[k]);
function waysHtml(){
  const e=state.est;if(!e||!e.opts||!e.opts.length)return '';
  const p=state.plan,y=currentYield(),add=asideIn();
  let h='<div class="lbl">When do you leave?</div>';
  e.opts.forEach((o,i)=>{const w=wayPlan(o),on=wayOn(w);
    h+='<div class="way"><div class="pickhead"><b>'+esc(o.n)+'</b><span class="num">'+fmtE(monthlyBudget(w.principal,w.floor,y,p.end-w.start))+'/mo</span></div><div class="sub">Leave around '+endLabel(w.start)+(o.when?' · '+esc(o.when):'')+'</div><div class="sub num">Pot '+fmtK(o.lo+add)+'–'+fmtK(o.hi+add)+', middle '+fmtK(w.principal)+' · '+fmtK(w.floor)+' left at the end</div>'+(o.why?'<div class="sub">'+esc(o.why)+'</div>':'')+'<button type="button" class="btgl" data-way="'+i+'"'+(on?' disabled':'')+'>'+(on?'✓ on the dials now':'▸ put this on the dials')+'</button></div>';});
  if(ui.before)h+='<button type="button" class="btgl" id="wayBack">↩ back to my own dials</button>';
  if(e.aside&&e.aside.length){const out=e.aside.reduce((a,x)=>a+x.v,0)-add;
    h+='<div class="lbl sect">Count this in the pot?</div>'+e.aside.map((a,i)=>'<label class="lrow asd"><span><input type="checkbox" data-aside="'+i+'"'+(a.on?' checked':'')+'> '+esc(a.n)+'</span><span class="num">'+fmtE(a.v)+'</span></label>').join('');
    h+='<div class="foot">'+(out>0?fmtE(out)+' stays outside the pot. In your mix it would pay about '+fmtE(out*y/1200)+' a month in yield. ':'All of it is in the pot now, so it is no longer free to buy something else with. ')+'The same euro cannot do both.</div>';}
  return h+'<div class="foot">Same mix, same plan end, and the same distance between pot and floor as on your dials. Pots are rounded down to €5k. Estimate of '+dayLabel(e.asOf)+'.</div>';
}
function renderWays(){
  const el=$('#ways');if(!el)return;const h=waysHtml();el.innerHTML=h;el.hidden=!h;
  const go=()=>{save();renderEngine();renderRest();};
  $$('#ways [data-way]').forEach(b=>b.onclick=()=>{const p=state.plan,w=wayPlan(state.est.opts[+b.dataset.way]);if(!ui.before)ui.before={principal:p.principal,floor:p.floor,start:p.start};Object.assign(p,w);go();toast('Dials set');});
  $$('#ways [data-aside]').forEach(b=>b.onchange=()=>{const i=+b.dataset.aside,was=state.est.opts.findIndex(o=>wayOn(wayPlan(o)));   /* a way that is on the dials follows the switch */
    state.est.aside[i].on=b.checked;if(was>=0)Object.assign(state.plan,wayPlan(state.est.opts[was]));go();const f=$('#ways [data-aside="'+i+'"]');if(f)f.focus({preventScroll:true});});
  const k=$('#wayBack');if(k)k.onclick=()=>{Object.assign(state.plan,ui.before);ui.before=null;go();toast('Your own dials are back');};
}
function renderEngine(){
  const p=state.plan,en=engineNumbers(),di=driftInfo(),n=horizon(p);
  let h=secDiv('01','Engine','what the pot pays you');
  h+='<div class="hero"><div class="heron" id="heroW">'+fmtE(en.w)+'</div><div class="herosub">a month · down to <span id="heroFloor">'+fmtE(p.floor)+'</span> · <span id="heroSpan">'+endLabel(p.start)+' → '+endLabel(p.end)+'</span></div><div class="herobk" id="heroBk">'+heroBk(en)+'</div></div>';
  h+='<div class="card"><div class="lbl">Your dials</div>';
  h+=slider('Start principal','prS','prV',fmtE(p.principal),0,800000,5000,p.principal,estLine());
  h+=slider('Floor at plan end','flS','flV',fmtE(p.floor),0,p.principal,5000,Math.min(p.floor,p.principal));
  h+=slider('Plan start: you leave and start spending','stS','stV',endLabel(p.start),startMin(),p.end-6,3,p.start);
  h+=slider('Plan end: possible return','tmS','tmV',endLabel(p.end)+' · '+n+' mo',6,156,6,p.end);
  h+='<div class="fchk" id="chkFloor">'+floorCheck(p.floor,p.end).html+'</div>';
  h+=numRow('Inflation','turns the floor into today’s money','inEng',inflEng(),'inputmode="decimal" min="0" max="20" step="0.1"','','% a year');
  h+=numRow('Home target','what it would cost today; grown to <span id="hmWhen">'+endLabel(p.end)+'</span>','hmIn',homeToday(),'style="width:6.2em" inputmode="numeric" min="0" step="5000"','€');
  h+=numRow('House price growth','separate, because Dutch homes have outrun inflation','inHome',inflHome(),'inputmode="decimal" min="0" max="20" step="0.1"','','% a year')+'</div>';
  h+='<div class="card" id="ways" hidden></div>';
  h+='<div class="card"><div class="lbl">Instrument mix</div>';
  for(const b of BLENDS){
    const y=blendYield(b.mix),open=ui.blend===b.id;
    h+='<div class="pick'+(b.id===p.blend?' on':'')+'" data-blend="'+b.id+'"><input type="radio" id="bl-'+b.id+'" name="blend" value="'+b.id+'"'+(b.id===p.blend?' checked':'')+'><div class="pickbody"><label class="pickhead" for="bl-'+b.id+'"><b>'+esc(b.name)+'</b><span class="num">'+pct(y)+' · '+fmtE(monthlyBudget(p.principal,p.floor,y,n))+'/mo</span></label>';
    h+='<span class="picksub" data-sub>'+esc(fill(b.sub,b))+'</span><span class="pickfirm" data-firm>'+firmLine(b.mix)+'</span>';
    if(open){h+='<div class="bdet">';
      for(const k in b.mix){const i=INSTRUMENTS[k];
        h+='<div class="brow2"><span><b>'+Math.round(b.mix[k]*100)+'%</b> '+esc(i.name)+'</span><span class="num" data-slice="'+k+'">'+sliceTxt(b,k)+'</span></div><span class="bref">'+esc(i.ref)+'</span><span class="bwhy" data-whyof="'+k+'">'+esc(fill(b.why[k],b))+'</span>';}
      h+='</div>';
    }else h+='<span class="pickcomp">'+Object.keys(b.mix).map(k=>Math.round(b.mix[k]*100)+'% '+esc(INSTRUMENTS[k].name)).join(' · ')+'</span>';
    h+='<button type="button" class="btgl" data-bd="'+b.id+'" aria-expanded="'+open+'">'+(open?'▾ hide the details':'▸ what each part does')+'</button></div></div>';
  }
  h+='<div class="pick'+(p.blend==='custom'?' on':'')+'"><input type="radio" id="bl-custom" name="blend" value="custom"'+(p.blend==='custom'?' checked':'')+'><div class="pickbody"><div class="pickhead"><label for="bl-custom"><b>Custom yield</b></label><span class="num cywrap"><input type="number" id="cyIn" aria-label="Custom net yield" class="cyin" inputmode="decimal" min="0" max="12" step="0.01" value="'+custY()+'">% · <span id="cyW">'+fmtE(monthlyBudget(p.principal,p.floor,custY(),n))+'/mo</span></span></div><span class="picksub">Type any net yield. Select it and the whole app runs on it.</span></div></div>';
  h+='<div class="anchorline chip-'+di.cls+'"><b>'+di.glyph+'</b> '+esc(di.txt)+'</div>';
  h+='<div class="foot">Yields are after fund fees. From top to bottom you trade cash on hand for income. Headlines about 10- or 30-year rates say little about these mixes: look at the duration.</div></div>';
  h+='<div class="card"><div class="lbl">Crypto, next to the plan</div><input type="number" id="slv" aria-label="Crypto value in euros" class="numin" min="0" step="5000" value="'+p.sleeve+'"><div id="lensT"></div></div>';
  h+='<div class="lbl sect">Where your accounts stand when you leave</div><div class="card">';
  for(const b of BROKERS)h+='<div class="brow">'+chip(b.v,b.glyph,b.word)+'<div><b>'+esc(b.n)+'</b><div class="sub">'+esc(b.d)+'</div></div></div>';
  h+='</div>';
  $('#view-engine').innerHTML=h;bindEngine();renderLens();renderWays();
}
const heroBk=en=>'≈ '+fmtE(en.yieldMo)+' yield + '+fmtE(en.draw)+' from the pot';
const sliceTxt=(b,k)=>pct(instYield(k))+(state.plan.principal>0?' · '+fmtK(state.plan.principal*b.mix[k]):'');
function renderLens(){
  const p=state.plan,a=anchorC(),el=$('#lensT');if(!el)return;
  el.innerHTML=[['today',1],['2×',2],['5×',5]].map(([l,m])=>'<div class="lrow"><span>'+l+'</span><span class="num">'+fmtE(p.sleeve*m)+'</span></div>').join('')+'<div class="foot">Selling from '+a.f+' '+esc(a.n)+'. '+esc(cap(a.anchor.verdict))+'. Nothing in the plan depends on this number.</div>';
}
/* Patches every live figure in Engine without rebuilding it, so sliders and inputs keep focus. */
function updateEngine(){
  const p=state.plan,en=engineNumbers(),n=horizon(p),set=(id,t)=>{$(id).textContent=t;};
  set('#heroW',fmtE(en.w));set('#heroFloor',fmtE(p.floor));set('#heroBk',heroBk(en));set('#heroSpan',endLabel(p.start)+' → '+endLabel(p.end));
  set('#prV',fmtE(p.principal));set('#flV',fmtE(p.floor));set('#stV',endLabel(p.start));set('#tmV',endLabel(p.end)+' · '+n+' mo');set('#hmWhen',endLabel(p.end));
  $('#chkFloor').innerHTML=floorCheck(p.floor,p.end).html;
  const fl=$('#flS');fl.max=p.principal;fl.value=p.floor;
  const st=$('#stS');st.min=startMin();st.max=p.end-6;st.value=p.start;
  $$('#view-engine .pick[data-blend]').forEach(el=>{const b=BLENDS.find(x=>x.id===el.dataset.blend),y=blendYield(b.mix);
    el.querySelector('.pickhead .num').textContent=pct(y)+' · '+fmtE(monthlyBudget(p.principal,p.floor,y,n))+'/mo';
    el.querySelector('[data-sub]').textContent=fill(b.sub,b);el.querySelector('[data-firm]').textContent=firmLine(b.mix);
    el.querySelectorAll('[data-slice]').forEach(x=>x.textContent=sliceTxt(b,x.dataset.slice));
    el.querySelectorAll('[data-whyof]').forEach(x=>x.textContent=fill(b.why[x.dataset.whyof],b));});
  set('#cyW',fmtE(monthlyBudget(p.principal,p.floor,custY(),n))+'/mo');renderWays();
}
function renderRest(){renderNow();renderMatch();renderPath();renderBooks();}   /* everything that reads the dials but is not Engine */
function bindEngine(){
  const p=()=>state.plan,live=()=>{save();updateEngine();};
  const dial=(id,fn)=>{const el=$(id);el.oninput=e=>{fn(+e.target.value||0);live();};el.onchange=renderRest;};
  dial('#prS',v=>{p().principal=v;if(p().floor>v)p().floor=v;});
  dial('#flS',v=>{p().floor=Math.min(v,p().principal);});
  dial('#stS',v=>{p().start=Math.max(startMin(),Math.min(p().end-6,v));});
  dial('#tmS',v=>{p().end=Math.min(156,Math.max(6,v||48));if(p().start>p().end-6)p().start=Math.max(START_MIN,p().end-6);});
  $$('input[name=blend]').forEach(r=>r.onchange=e=>{p().blend=e.target.value;save();renderEngine();renderRest();});
  $$('#view-engine .btgl').forEach(b=>b.onclick=()=>{ui.blend=ui.blend===b.dataset.bd?null:b.dataset.bd;renderEngine();});
  const num=(id,key,clean,after)=>{const el=$(id);el.oninput=e=>{p()[key]=+e.target.value;live();};el.onchange=e=>{p()[key]=clean();e.target.value=p()[key];live();if(after)after();};};
  num('#inEng','inflEng',inflEng);num('#hmIn','home',homeToday);num('#inHome','inflHome',inflHome);
  num('#cyIn','customY',custY,()=>{if(p().blend==='custom')renderRest();});
  $('#slv').onchange=e=>{const v=+e.target.value;p().sleeve=isFinite(v)?Math.max(0,v):0;e.target.value=p().sleeve;save();renderLens();};
}

/* ---------- MATCH ---------- */
function fxLine(){
  const cs=COUNTRIES.filter(c=>c.roles.includes('live')&&!c.out&&c.cur),avg=cs.reduce((a,c)=>a+fxFactor(c)-1,0)/cs.length*100;
  return 'Exchange rates: ECB, '+dayLabel(fxAsOf())+(fxLive()&&fresh(state.fx)?', updated daily':' (not live right now)')+'. Living costs are on average '+Math.abs(avg).toFixed(0)+'% '+(avg>=0?'higher':'lower')+' in euros than when they were priced in July and August 2026.';
}
function countryCard(c,w){
  const open=ui.cc===c.cc,ins=insOnState(),col=colOf(c),req=col+insAmt(),v=verdict(w,req);
  let tags='';
  if(c.blocks)tags+='<span class="tag">'+esc(c.blocks)+'</span>';
  if(c.anchor&&!c.out)tags+='<span class="tag ok">can sell from here</span>';
  if(c.avoid)tags+='<span class="tag bad">never become resident</span>';
  if(c.demoted&&!c.out)tags+='<span class="tag">not a base</span>';
  let h='<div class="card cc'+(open?' open':'')+'" data-cc="'+c.cc+'"><div class="chead" role="button" tabindex="0" aria-expanded="'+open+'"><div><b>'+c.f+' '+esc(c.n)+'</b> <span class="sub">'+esc(c.col.city)+'</span>'+(c.col.verified?'':' '+estmark())+tags+'<div class="sub num">'+(ins?fmtE(col)+' + '+fmtE(INSURANCE)+' insurance = ':'')+'<span class="tot">'+fmtE(req)+'</span>'+(ins?'':' <span class="insoff">insurance off</span>')+'</div></div>'+chip(v.cls,v.glyph,v.word+' '+signed(v.m))+'</div>';
  if(c.places){h+='<div class="places">'+(state.plan.colMode==='n'?'<div class="placelbl">places at the costed level</div>':'');
    for(const pl of c.places){const q=costF(c,pl.f)+insAmt(),pv=verdict(w,q);
      h+='<div class="placerow"><span class="chip '+pv.cls+' pmini"><b>'+pv.glyph+'</b></span><div class="pinfo"><b>'+esc(pl.name)+'</b> <span class="sub">'+esc(pl.sub||'')+'</span>'+(pl.pool?' '+poolmark():'')+(pl.beefMix?' '+mixmark():'')+'<div class="sub num"><span class="tot">'+fmtE(q)+'</span> · '+pv.word+' '+signed(pv.m)+'</div>'+(open&&pl.note?'<div class="pnote sub">'+esc(pl.note)+'</div>':'')+'</div></div>';}
    h+='</div>';}
  if(open){const d=(fxFactor(c)-1)*100;
    h+='<div class="cbody">'+kv('Stay',c.stay)+kv('Longest realistic stay',c.maxstay)+(c.res?kv('What makes you tax resident',c.res.replace(/^⚠ /,'')):'')+kv('Coaching income',c.work)+kv('What the cost covers',c.col.note);
    if(c.cur)h+=kv('Currency',cap(FX.names[c.cur])+': '+(Math.abs(d)<0.5?'about the same in euros as when this was priced':Math.abs(d).toFixed(0)+'% '+(d>0?'dearer':'cheaper')+' in euros than when this was priced')+'. Visa costs included: '+(visaOf(c)?'about '+fmtE(visaOf(c))+' a month.':'none.'));
    h+=kv('Note',c.note);
    if(c.demoted)h+='<div class="notep">'+esc(c.demoted)+'</div>';
    if(c.avoid)h+='<div class="notep">'+esc(c.avoid)+'</div>';
    if(c.checked)h+=kv('Checked '+dayLabel(DATA_STAMP),c.checked.ok)+kv('Still to confirm',c.checked.open);
    h+='<span class="stamp'+(stampAge(c.stamp)>COST_STALE?' floorwarn':'')+'">costs priced '+dayLabel(c.stamp)+(stampAge(c.stamp)>COST_STALE?' · check again':'')+'</span></div>';}
  return h+'</div>';
}
function renderMatch(){
  const p=state.plan,w=engineNumbers().w,ins=insOnState();
  let h=secDiv('02','Match','where that money lands');
  h+='<div class="card"><div class="matchhead"><div><div class="lbl">Your budget</div><div class="heron sm num">'+fmtE(w)+'<span class="permo">/mo</span></div></div><div class="colswitch"><button data-m="f" aria-pressed="'+(p.colMode==='f')+'" class="'+(p.colMode==='f'?'on':'')+'">Costed</button><button data-m="n" aria-pressed="'+(p.colMode==='n')+'" class="'+(p.colMode==='n'?'on':'')+'">Comfort</button></div></div>';
  h+='<div class="instog"><span class="instog-lbl">Health insurance <b>€'+INSURANCE+'/mo</b> <span class="sub">same everywhere</span></span><div class="colswitch"><button data-ins="on" aria-pressed="'+ins+'" class="'+(ins?'on':'')+'">Included</button><button data-ins="off" aria-pressed="'+!ins+'" class="'+(ins?'':'on')+'">Off</button></div></div>';
  h+='<div class="foot"><b>Costed</b> is your own list, line by line: rent, two meals out plus breakfast in, about 80 g protein a day, a place to work, visa. <b>Comfort</b> is a roomier guide estimate. Flights come on top.</div><div class="foot">'+esc(fxLine())+'</div></div>';
  h+='<div class="card"><div class="lbl">What if you spend less (or more)</div><input type="number" id="spIn" aria-label="Your monthly spend in euros" class="numin" inputmode="numeric" min="0" step="10" value="'+p.spend+'">'+numRow('Inflation','for this card only','inSpend',inflSpend(),'inputmode="decimal" min="0" max="20" step="0.1"','','% a year')+'<div id="spT"></div></div>';
  h+='<div class="lbl sect">Where you can live</div><div class="foot">'+poolmark()+' priced with pool and gym. '+mixmark()+' chicken, fish or goat instead of beef.</div>';
  const lives=COUNTRIES.filter(c=>c.roles.includes('live')).map(c=>({c,m:w-reqFor(c)})).sort((a,b)=>b.m-a.m);
  for(const r of lives)if(!r.c.out)h+=countryCard(r.c,w);
  const outs=lives.filter(r=>r.c.out);
  h+='<button type="button" class="more" id="outsBtn" aria-expanded="'+ui.outs+'">'+(ui.outs?'▾ hide':'▸ show')+' what is ruled out: '+outs.map(r=>esc(r.c.n)).join(', ')+'</button>';
  if(ui.outs)for(const r of outs)h+=countryCard(r.c,w);
  h+='<div class="lbl sect">Where you could be when you sell crypto</div>';
  for(const c of COUNTRIES.filter(x=>x.anchor&&(!x.out||x.cc===p.anchor))){const a=c.anchor,on=p.anchor===c.cc;
    h+='<label class="pick anch'+(on?' on':'')+'"><input type="radio" name="anchor" value="'+c.cc+'"'+(on?' checked':'')+'><span class="pickbody"><span class="pickhead"><b>'+c.f+' '+esc(c.n)+'</b>'+(c.primary?' <span class="star">⭐ first choice</span>':'')+'</span><span class="picksub">'+esc(cap(a.verdict))+'</span>';
    if(on){h+='<span class="kv"><span>Crypto sale</span>'+esc(a.off)+'</span><span class="kv"><span>Coaching</span>'+esc(a.coach)+'</span>';for(const g of a.gates)h+='<span class="gate"><b>⚠</b> '+esc(g)+'</span>';}
    h+='</span></label>';}
  h+='<div class="lbl sect">Stopovers to click from</div><div class="card">';
  for(const c of COUNTRIES.filter(x=>x.roles.includes('hub')))h+='<div class="brow hubrow"><b class="hubname">'+c.f+' '+esc(c.n)+'</b><div class="sub num">'+fmtE(c.hub.wb)+'–'+fmtE(c.hub.wm)+' a week · '+esc(c.hub.note)+'</div></div>';
  h+='<div class="foot">A preference, not a requirement: it closes one open question about Philippine tax and does nothing for Dutch tax.</div></div>';
  $('#view-match').innerHTML=h;
  $$('#view-match [data-m]').forEach(b=>b.onclick=()=>{p.colMode=b.dataset.m;save();renderMatch();});
  $$('#view-match [data-ins]').forEach(b=>b.onclick=()=>{p.insOn=b.dataset.ins==='on';save();renderMatch();});
  onTap('#view-match .cc .chead',el=>{const cc=el.parentElement.dataset.cc;ui.cc=ui.cc===cc?null:cc;renderMatch();});
  $('#outsBtn').onclick=()=>{ui.outs=!ui.outs;renderMatch();};
  $$('input[name=anchor]').forEach(r=>r.onchange=e=>{p.anchor=e.target.value;save();renderMatch();renderLens();});
  $('#spIn').oninput=e=>{const v=+e.target.value;p.spend=isFinite(v)?Math.max(0,v):0;save();renderSpend();};$('#spIn').onchange=e=>{e.target.value=p.spend;};
  const isp=$('#inSpend');isp.oninput=e=>{p.inflSpend=+e.target.value;save();renderSpend();};isp.onchange=e=>{p.inflSpend=inflSpend();e.target.value=p.inflSpend;save();renderSpend();};
  renderSpend();
}
function renderSpend(){
  const p=state.plan,el=$('#spT');if(!el)return;
  if(!(p.spend>0)){el.innerHTML='<div class="foot">Type what you expect to spend a month, all in. This shows where the pot ends.</div>';return;}
  if(!(p.principal>0)){el.innerHTML='<div class="foot">Set the start principal first.</div>';return;}
  const s=surplusProj(p.spend),row=(l,v)=>'<div class="lrow"><span>'+l+'</span><span class="num">'+v+'</span></div>';
  el.innerHTML=row('pot at '+endLabel(p.end),fmtS(s.end))+row('in today’s euros',fmtS(s.real))+row('against your start',signed(s.end-p.principal))+row('left over in month one',signed(p.principal*s.y/100/12-p.spend)+'/mo')+'<div class="foot">Spend under '+fmtE(s.keep)+' a month and the pot also keeps up with inflation.</div>'+(s.end<p.floor?'<div class="notep">⚠ This ends below your floor of '+fmtE(p.floor)+'.</div>':'');
}

/* ---------- PATH ---------- */
function renderPath(){
  let h=secDiv('03','Path','what to do, in order');
  h+='<div class="card"><div class="lbl">Agenda</div>';
  for(const i of agendaItems()){const m=i.m,open=ui.mon===m.k;
    h+=expander('mon',m.k,open,dueChip(i.due)+'<div class="mgrow"><b>'+esc(m.t)+'</b><div class="sub">'+esc(fill(m.lede))+'</div>',esc(fill(m.d)+(i.out?' ⚠ The published dates have run out; add the new calendar.':'')));}
  const old=Object.values(INSTRUMENTS).reduce((a,i)=>i.stamp<a?i.stamp:a,DATA_STAMP),age=stampAge(old);
  h+='<div class="foot'+(age>STALE_DAYS?' floorwarn':'')+'">Text checked '+dayLabel(DATA_STAMP)+' · oldest yield '+dayLabel(old)+(age>STALE_DAYS?' · out of date, refresh':'')+'</div></div>';
  for(const ph of PATH){const done=ph.steps.filter(s=>state.steps[s.id]).length;
    h+='<div class="phase"><div class="phead"><b>'+esc(ph.name)+'</b><span class="sub">'+esc(ph.when)+'</span><span class="num prog">'+done+'/'+ph.steps.length+'</span></div>';
    for(const s of ph.steps){const on=!!state.steps[s.id],open=ui.step===s.id;
      h+='<div class="step'+(on?' done':'')+'"><label class="sbox"><input type="checkbox" data-step="'+s.id+'"'+(on?' checked':'')+' aria-label="'+esc(s.t)+'"></label><div class="stxt"'+(s.why?' role="button" tabindex="0" aria-expanded="'+open+'"':'')+' data-why="'+s.id+'"><b>'+esc(s.t)+'</b>'+(s.when?' <span class="when">'+esc(s.when)+'</span>':'')+(open&&s.why?'<span class="dep">'+esc(s.why)+'</span>':'')+'</div>'+(s.why?'<span class="sub mtog" aria-hidden="true">'+(open?'−':'+')+'</span>':'')+'</div>';}
    h+='</div>';}
  h+='<button type="button" class="more" id="setBtn" aria-expanded="'+ui.settled+'">'+(ui.settled?'▾ hide':'▸ show')+' what is settled ('+SETTLED.length+')</button>';
  if(ui.settled)h+='<div class="card">'+SETTLED.map(s=>'<div class="brow"><div><b>'+esc(s[1])+'</b><div class="sub">'+esc(s[2])+'</div></div></div>').join('')+'</div>';
  $('#view-path').innerHTML=h;
  onTap('#view-path .mrow',el=>{const k=el.dataset.mon;ui.mon=ui.mon===k?null:k;renderPath();});
  onTap('#view-path .stxt[role]',el=>{const k=el.dataset.why;ui.step=ui.step===k?null:k;renderPath();});
  $$('#view-path input[data-step]').forEach(cb=>cb.onchange=()=>{if(cb.checked)state.steps[cb.dataset.step]=true;else delete state.steps[cb.dataset.step];save();renderPath();renderNow();});
  $('#setBtn').onclick=()=>{ui.settled=!ui.settled;renderPath();};
}

/* ---------- PLAYBOOKS ---------- */
function renderBooks(){
  let h=secDiv('04','Playbooks','if something happens');
  for(const b of PLAYBOOKS){const open=ui.book===b.id;
    h+='<div class="card cc book-'+b.accent+(open?' open':'')+'" data-book="'+b.id+'"><div class="chead" role="button" tabindex="0" aria-expanded="'+open+'"><div><span class="bicon">'+b.icon+'</span> <b>'+esc(b.title)+'</b>'+(b.sub?'<div class="sub">'+esc(b.sub)+'</div>':'')+'</div><span class="sub" aria-hidden="true">'+(open?'−':'+')+'</span></div>';
    if(open)h+='<div class="cbody">'+b.body.map(s=>s.h?kv(s.h,fill(s.p)):'<div class="notep plain">'+esc(fill(s.p))+'</div>').join('')+'</div>';
    h+='</div>';}
  h+='<div class="foot disc">Your own planning notes, not financial, tax, legal or immigration advice. Check before you act.</div>';
  $('#view-books').innerHTML=h;
  onTap('#view-books .cc .chead',el=>{const id=el.parentElement.dataset.book;ui.book=ui.book===id?null:id;renderBooks();});
}

/* ---------- page: one scroll, four tabs ---------- */
const VIEWS=['engine','match','path','books'];
function setActive(v){$$('#tabbar button').forEach(b=>b.classList.toggle('on',b.dataset.view===v));}
function renderAll(){renderEngine();renderRest();}
function setupSpy(){const o=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting)setActive(e.target.id.replace('view-',''));}),{rootMargin:'-45% 0px -50% 0px',threshold:0});VIEWS.forEach(v=>o.observe($('#view-'+v)));}

/* ---------- menu: version, backup, reset ---------- */
function closeMenu(){$('#sheetWrap').hidden=true;}
function backupText(){return JSON.stringify({waypoint:APP_VERSION,saved:today(),plan:state.plan,steps:state.steps,est:state.est});}
/* Takes a full backup or only a part of one (for example just the departure estimate). Returns an error text, or '' when it worked. */
function restoreText(t){
  let j;try{j=JSON.parse(t);}catch(e){return 'That is not a Waypoint backup.';}
  if(!j||typeof j!=='object'||Array.isArray(j)||!(j.plan||j.steps||j.est))return 'That is not a Waypoint backup.';
  if(j.est&&!goodEst(j.est))return 'The departure estimate in that text is incomplete.';
  if(j.plan){state.plan=cleanPlan(j.plan,state.plan);ui.before=null;}
  if(j.steps)state.steps=cleanSteps(j.steps);
  if(j.est)state.est=cleanEst(j.est);
  save();return '';
}
function openMenu(){
  $('#sheet').innerHTML='<div class="lbl">Waypoint '+APP_VERSION+'</div><div class="sub">Text checked '+dayLabel(DATA_STAMP)+'. '+esc(ECB_STAMP.note)+'</div><button id="mUpd">Check for updates</button><div class="lbl sect">Backup and restore</div><div class="sub">Your dials, checkmarks and departure estimate live only in this browser. Copy this text to keep or move them; paste one here to restore.</div><textarea id="mTxt" class="numin" rows="4" aria-label="Backup text"></textarea><button id="mCopy">Copy backup</button><button id="mRest">Restore from the text above</button><button id="mReset" class="danger">Reset everything</button>';
  $('#mTxt').value=backupText();$('#sheetWrap').hidden=false;
  $('#mUpd').onclick=checkUpdates;
  $('#mCopy').onclick=async()=>{const b=backupText();$('#mTxt').value=b;try{await navigator.clipboard.writeText(b);toast('Backup copied');}catch(e){$('#mTxt').select();toast('Select the text and copy it');}};
  $('#mRest').onclick=()=>{const t=$('#mTxt').value;if(!confirm('Load this text? Only the parts that are in it get replaced.'))return;const err=restoreText(t);if(err){toast(err);return;}closeMenu();renderAll();toast('Restored');};
  $('#mReset').onclick=()=>{if(confirm('Reset your dials, checkmarks and estimate? Copy a backup first if you want them back.')){state=defaults();ui.before=null;save();closeMenu();renderAll();toast('Reset');}};
}
async function checkUpdates(){
  try{const t=await(await fetch('app.js?t='+Date.now(),{cache:'no-store'})).text(),m=t.match(/APP_VERSION='([^']+)'/);
    toast(m&&m[1]!==APP_VERSION?'Version '+m[1]+' is ready: close and reopen the app':'Up to date ('+APP_VERSION+')');
  }catch(e){toast('Could not check. Are you offline?');}
}
function init(){
  if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
  if(typeof DATA_VERSION==='undefined'||DATA_VERSION!==APP_VERSION){$('#view-engine').innerHTML='<div class="card">Only half of an update has arrived. Close the app and open it again in a few minutes. Your dials and checkmarks are safe.</div>';return;}
  $$('#tabbar button').forEach(b=>b.onclick=()=>$('#view-'+b.dataset.view).scrollIntoView({behavior:'smooth',block:'start'}));
  $('#menuBtn').onclick=openMenu;
  $('#sheetWrap').onclick=e=>{if(e.target.id==='sheetWrap')closeMenu();};
  $('#hstamp').textContent='checked '+dayLabel(DATA_STAMP);
  renderAll();setupSpy();setActive('engine');
  fetchECB();fetchFX();
}
if(typeof document!=='undefined')init();
