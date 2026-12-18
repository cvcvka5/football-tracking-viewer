"use strict";
const PW=105,PH=68,GX=70,GY=45,OB_TAU=20;
let GOAL_AT=16;   // seconds into the play where the event happens; set per play from raw.at
const css=getComputedStyle(document.documentElement);
const tok=n=>css.getPropertyValue(n).trim();
const COL={a:tok('--a'),aFill:tok('--a-fill'),b:tok('--b'),onB:tok('--on-b'),turf:tok('--turf'),turf2:tok('--turf2'),line:tok('--line'),mute:tok('--mute'),ink:tok('--ink'),bg:tok('--bg')};
const $=id=>document.getElementById(id);
const cv=$('pitch'),cx=cv.getContext('2d'),sp=$('spark'),sx=sp.getContext('2d');
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
const EMBED=new URLSearchParams(location.search).has('embed');
if(EMBED)document.documentElement.classList.add('embed');
let XT=null,XW=null,XTF=null,qpred=null,MATCHES=[],MATCH='m2',PLAYS=[],MSTATS=null,picked=null,cache={},P=null,cur=0,t=0,speed=1,playing=!reduce,showCtrl=true,showTrail=true,showFree=true,showShape=false,showOff=false,showOpt=true,showObso=false,showRuns=true,useBall=false,chartMode='box',rec=null,last=performance.now(),lastKi=-1;
let S=1,CW=0,CH=0,DPR=1,portrait=false,base=null,ctl=null,ctlg=null,img=null,sparkBuf=null;

/* ---------- data prep ---------- */
function fill(a){
  const n=a.length;let i=0;while(i<n&&a[i]==null)i++;if(i===n)return null;
  for(let k=0;k<i;k++)a[k]=a[i];
  let prev=i;
  for(let k=i+1;k<n;k++){
    if(a[k]==null)continue;
    if(k-prev>1)for(let m=prev+1;m<k;m++)a[m]=a[prev]+(a[k]-a[prev])*(m-prev)/(k-prev);
    prev=k;
  }
  for(let k=prev+1;k<n;k++)a[k]=a[prev];
  return a;
}
async function build(raw){
  const n=raw.n,dt=raw.dur/(n-1);
  const flip=raw.flip;
  const f=v=>v==null?null:(flip?1-v:v);
  const mk=(side,team)=>{const out=[];
    for(const num in side){
      const x=fill(side[num][0].map(f)),y=fill(side[num][1].map(f));
      if(!x||!y)continue;
      out.push({num,team,x:x.map(v=>v*PW),y:y.map(v=>v*PH)});
    }return out;};
  const ps=mk(raw.home,0).concat(mk(raw.away,1));
  const bxx=fill(raw.ball[0].map(f)),byy=fill(raw.ball[1].map(f));
  if(!bxx||!byy)throw new Error('ball data missing');
  const ball={x:bxx.map(v=>v*PW),y:byy.map(v=>v*PH)};
  const atk=raw.team==='Home'?0:1;
  for(const p of ps){p.vx=[];p.vy=[];
    for(let k=0;k<n;k++){const a=Math.max(0,k-2),b=Math.min(n-1,k+2),d=(b-a)*dt||1;
      let vx=(p.x[b]-p.x[a])/d,vy=(p.y[b]-p.y[a])/d;const s=Math.hypot(vx,vy);if(s>9){vx*=9/s;vy*=9/s;}
      p.vx.push(vx);p.vy.push(vy);}}
  /* pitch control (see pitchcontrol.js) and the free-player check, one pass per frame */
  const N=ps.length,PC=window.PitchControl,GXY=GX*GY;
  const ctrlGrid=new Uint8Array(n*GXY),share=new Float32Array(n),box=new Float32Array(n);
  const carrier=new Int8Array(n),freeAt=[],press=new Uint8Array(n),lineX=new Float32Array(n),ent=new Float32Array(n),thr=new Float32Array(n),ob=new Float32Array(n);
  const pl={n:N,x:new Float64Array(N),y:new Float64Array(N),vx:new Float64Array(N),vy:new Float64Array(N),team:new Uint8Array(N)};
  const g=new Float32Array(GXY);
  for(let q=0;q<N;q++)pl.team[q]=ps[q].team;
  const SH=window.Shape,meanX=ps.map(p=>p.x.reduce((a,b)=>a+b,0)/n),own=[atk===0?0:PW,atk===1?0:PW];
  const gk=[SH.keeperIndex(meanX,pl.team,0,own[0]),SH.keeperIndex(meanX,pl.team,1,own[1])];
  const area=[new Float32Array(n),new Float32Array(n)],line=[new Float32Array(n),new Float32Array(n)];
  for(let k=0;k<n;k++){
    if(k%20===19)await new Promise(r=>setTimeout(r)); /* let the page paint and respond while a play builds */
    for(let q=0;q<N;q++){pl.x[q]=ps[q].x[k];pl.y[q]=ps[q].y[k];pl.vx[q]=ps[q].vx[k];pl.vy[q]=ps[q].vy[k];}
    PC.controlGrid(pl,GX,GY,PW,PH,g,null,useBall?[ball.x[k],ball.y[k]]:null);
    const off=k*GXY;for(let i=0;i<GXY;i++)ctrlGrid[off+i]=Math.round(g[i]*255);
    const sm=PC.summarise(g,GX,GY,PW,PH,atk);share[k]=sm.share;box[k]=sm.box;
    ent[k]=window.Threat.entropy(g);if(XW){thr[k]=window.Threat.share(g,atk,XW);}
    const fp=PC.freePlayers(pl,ball.x[k],ball.y[k],atk);carrier[k]=fp.carrier;freeAt.push(fp.free);
    lineX[k]=SH.offside(pl,atk,ball.x[k],PW).x;
    press[k]=window.Press.near(pl,ball.x[k],ball.y[k],1-atk,window.Press.RADIUS).count;
    for(let tm=0;tm<2;tm++){const sh=SH.teamShape(pl,tm,gk[tm],own[tm]);area[tm][k]=sh.area;line[tm][k]=sh.lineHeight;}
  }
  const events=raw.events.map(e=>({t:e[0],team:e[1]==='Home'?0:1,type:e[2],sub:e[3],from:e[4],to:e[5]}));
  const runs=[];
  for(let q=0;q<N;q++){
    if(ps[q].team!==atk)continue;
    for(const r of window.Runs.detect({x:ps[q].x,y:ps[q].y,vx:ps[q].vx,vy:ps[q].vy},ball,lineX,dt)){
      const gx=Math.min(GX-1,Math.floor(ps[q].x[r.k1]/PW*GX)),gy=Math.min(GY-1,Math.floor(ps[q].y[r.k1]/PH*GY)),c=ctrlGrid[r.k1*GXY+gy*GX+gx]/255;
      runs.push({q,...r,open:atk===0?c:1-c});
    }
  }
  const PO=window.PassOptions,passOpts=[];
  for(const e of events){
    if(e.type!=='PASS'||e.team!==atk)continue;
    const kk=Math.max(0,Math.min(n-1,Math.round(e.t/dt))),car=ps.findIndex(p=>p.team===atk&&p.num===e.from);
    if(car<0)continue;
    for(let q=0;q<N;q++){pl.x[q]=ps[q].x[kk];pl.y[q]=ps[q].y[kk];pl.vx[q]=ps[q].vx[kk];pl.vy[q]=ps[q].vy[kk];}
    const played=ps.findIndex(p=>p.team===atk&&p.num===e.to),r=PO.compare(pl,car,atk,played,null,XTF);
    passOpts.push({t:e.t,k:kk,car,played:r.played,best:r.best});
  }
  const passes=events.filter(e=>e.type==='PASS'&&e.team===atk&&e.t<(raw.at??16)).length;
  return {raw,n,dt,ps,ball,ctrl:ctrlGrid,share,box,atk,player:raw.player,events,passes,passOpts,runs,press,carrier,freeAt,gk,own,area,line,ent,thr,ob};
}
function evText(e){
  const who=`Team ${e.team===0?'A':'B'} #${e.from}`,s=e.sub.toLowerCase().replace(/-/g,' ');
  switch(e.type){
    case 'PASS':return e.to?`${who} passes to #${e.to}`:`${who} passes`;
    case 'SHOT':return `${who} shoots${s?' ('+s+')':''}`;
    case 'RECOVERY':return `${who} wins the ball`;
    case 'BALL LOST':return `${who} loses the ball`;
    case 'CHALLENGE':return `${who} challenges`;
    case 'SET PIECE':return `${who} restarts play${s?' ('+s+')':''}`;
    default:return who;
  }
}

/* ---------- layout ---------- */
function pt(x,y){return portrait?[y*S,(PW-x)*S]:[x*S,y*S];}
function resize(){
  const w=cv.parentElement.getBoundingClientRect().width;if(!w)return;
  DPR=Math.min(window.devicePixelRatio||1,2);portrait=w<600;
  CW=Math.round(w*DPR);CH=Math.round(portrait?CW*PW/PH:CW*PH/PW);
  cv.width=CW;cv.height=CH;cv.style.height=(CH/DPR)+'px';
  S=portrait?CW/PH:CW/PW;
  sp.width=CW;sp.height=Math.round(96*DPR);
  drawBase();buildSpark();draw(true);
}
function drawBase(){
  base=document.createElement('canvas');base.width=CW;base.height=CH;const g=base.getContext('2d');
  g.save();if(portrait){g.translate(0,CH);g.rotate(-Math.PI/2);}
  for(let i=0;i<10;i++){g.fillStyle=i%2?COL.turf2:COL.turf;g.fillRect(i*PW*S/10,0,PW*S/10+1,PH*S);}
  g.strokeStyle='rgba(255,255,255,.55)';g.lineWidth=Math.max(1,S*.18);
  const R=(x,y,w,h)=>g.strokeRect(x*S,y*S,w*S,h*S);
  R(0,0,PW,PH);g.beginPath();g.moveTo(PW/2*S,0);g.lineTo(PW/2*S,PH*S);g.stroke();
  g.beginPath();g.arc(PW/2*S,PH/2*S,9.15*S,0,7);g.stroke();
  R(0,PH/2-20.16,16.5,40.32);R(PW-16.5,PH/2-20.16,16.5,40.32);
  R(0,PH/2-9.16,5.5,18.32);R(PW-5.5,PH/2-9.16,5.5,18.32);
  R(-2,PH/2-3.66,2,7.32);R(PW,PH/2-3.66,2,7.32);
  g.beginPath();g.arc(11*S,PH/2*S,9.15*S,-.93,.93);g.stroke();
  g.beginPath();g.arc((PW-11)*S,PH/2*S,9.15*S,Math.PI-.93,Math.PI+.93);g.stroke();
  g.restore();
  if(!ctl){ctl=document.createElement('canvas');ctl.width=GX;ctl.height=GY;ctlg=ctl.getContext('2d');img=ctlg.createImageData(GX,GY);}
}
const EV_TICK={'SHOT':8,'RECOVERY':6,'BALL LOST':6,'SET PIECE':6,'CHALLENGE':4,'PASS':3};
function chartSpec(){
  const ca=COL.a,cb=COL.b;
  if(chartMode==='area'){const mx=Math.max(500,Math.ceil(Math.max(...P.area[0],...P.area[1])/500)*500);
    return {title:'Compactness: area of the hull around the ten outfield players (m²)',min:0,max:mx,ticks:[0,mx/2,mx],fmt:v=>String(Math.round(v)),
      series:[{v:P.area[0],c:ca,l:'A'},{v:P.area[1],c:cb,l:'B'}]};}
  if(chartMode==='line'){const mx=Math.max(40,Math.ceil(Math.max(...P.line[0],...P.line[1])/10)*10);
    return {title:'Defensive line: mean distance of the four deepest outfielders from their own goal (m)',min:0,max:mx,ticks:[0,mx/2,mx],fmt:v=>String(Math.round(v)),
      series:[{v:P.line[0],c:ca,l:'A'},{v:P.line[1],c:cb,l:'B'}]};}
  if(chartMode==='press'){const mx=Math.max(4,Math.max(...P.press));
    return {title:'Pressure on the ball: defenders within 8 m',min:0,max:mx,ticks:[0,mx/2,mx],fmt:v=>String(Math.round(v)),series:[{v:Array.from(P.press),c:P.atk===0?cb:ca,l:'defenders'}]};}
  if(chartMode==='entropy'){const lo=Math.max(0,Math.floor(Math.min(...P.ent)*20)/20-.05),hi=Math.min(1,Math.ceil(Math.max(...P.ent)*20)/20+.05);
    return {title:'Contestedness in bits: 0 = every spot clearly one team\'s, 1 = all coin flips',min:lo,max:hi,ticks:[lo,(lo+hi)/2,hi],fmt:v=>v.toFixed(2),series:[{v:Array.from(P.ent),c:COL.mute,l:'entropy'}]};}
  if(chartMode==='obso'){if(!P.obDone&&XW){const g=new Float32Array(GX*GY);for(let k=0;k<P.n;k++){for(let i=0;i<GX*GY;i++)g[i]=P.ctrl[k*GX*GY+i]/255;P.ob[k]=window.Threat.obso(g,P.atk,XW,P.ball.x[k],P.ball.y[k],GX,GY,PW,PH,OB_TAU).sum*1000;}P.obDone=true;}
    const mx=Math.max(1e-6,...P.ob);return {title:'Off-ball scoring opportunity, simplified (sum over the pitch, arbitrary units)',min:0,max:mx*1.1,ticks:[0,mx/2,mx],fmt:v=>v.toFixed(1),series:[{v:Array.from(P.ob),c:P.atk===0?ca:cb,l:'attack'}]};}
  if(chartMode==='threat')return {title:'Threat-weighted control: the attackers\' share of the pitch\'s expected threat',min:0,max:1,ticks:[0,.5,1],fmt:v=>Math.round(v*100)+'%',series:[{v:Array.from(P.thr),c:P.atk===0?ca:cb,l:'share'}]};
  return {title:'Penalty-box control, attacking team',min:0,max:1,ticks:[0,.5,1],fmt:v=>Math.round(v*100)+'%',series:[{v:P.box,c:P.atk===0?ca:cb}]};
}
function buildSpark(){
  if(!P)return;
  const W=sp.width,H=sp.height,d=DPR,spec=chartSpec();
  sparkBuf=document.createElement('canvas');sparkBuf.width=W;sparkBuf.height=H;const g=sparkBuf.getContext('2d');
  const L=44*d,R=10*d,T=22*d,B=22*d,pw=W-L-R,ph=H-T-B;
  g.font=`${12*d}px system-ui,sans-serif`;g.fillStyle=COL.mute;g.textBaseline='top';g.textAlign='left';
  g.fillText(spec.title,L,3*d,pw-(spec.series.length>1?60*d:0));
  if(spec.series.length>1){g.textAlign='right';let x=W-R;for(const s of spec.series.slice().reverse()){g.fillStyle=s.c;g.fillText('Team '+s.l,x,3*d);x-=58*d;}g.fillStyle=COL.mute;}
  g.textAlign='right';g.textBaseline='middle';
  const yv=v=>T+ph*(1-(v-spec.min)/(spec.max-spec.min));
  for(const v of spec.ticks){const y=yv(v);g.fillText(spec.fmt(v),L-6*d,y);
    g.strokeStyle=COL.line;g.lineWidth=d;g.beginPath();g.moveTo(L,y);g.lineTo(W-R,y);g.stroke();}
  g.textAlign='center';g.textBaseline='top';
  const dur=P.raw.dur,xs=s=>L+pw*s/dur;
  g.fillText(`−${Math.round(GOAL_AT)} s`,xs(0)+14*d,H-B+6*d);g.fillText(P.raw.label.toLowerCase(),xs(GOAL_AT),H-B+6*d);
  g.setLineDash([3*d,3*d]);g.strokeStyle=COL.mute;g.beginPath();g.moveTo(xs(GOAL_AT),T);g.lineTo(xs(GOAL_AT),T+ph);g.stroke();g.setLineDash([]);
  for(const s of spec.series){
    g.strokeStyle=s.c;g.lineWidth=2*d;g.lineJoin='round';g.beginPath();
    for(let i=0;i<P.n;i++){const X=L+pw*i/(P.n-1),Y=yv(s.v[i]);i?g.lineTo(X,Y):g.moveTo(X,Y);}g.stroke();
  }
  /* event ticks on the baseline: tall white = shot, team colour for turnovers, short grey for passes */
  P.evX=[];
  for(const e of P.events){const h=(EV_TICK[e.type]||3)*d,X=xs(e.t);
    g.strokeStyle=e.type==='SHOT'?'#fff':e.type==='PASS'?COL.mute:(e.team===0?COL.a:COL.b);g.lineWidth=(e.type==='PASS'?1:2)*d;
    g.beginPath();g.moveTo(X,T+ph);g.lineTo(X,T+ph-h);g.stroke();P.evX.push([X,e.t]);}
  P.sparkGeom={L,pw,T,ph};
}

/* ---------- drawing ---------- */
function frameView(ki){
  if(P.fv&&P.fv.ki===ki)return P.fv.pl;
  const N=P.ps.length,pl={n:N,x:new Float64Array(N),y:new Float64Array(N),team:new Uint8Array(N)};
  for(let q=0;q<N;q++){pl.x[q]=P.ps[q].x[ki];pl.y[q]=P.ps[q].y[ki];pl.team[q]=P.ps[q].team;}
  P.fv={ki,pl};return pl;
}
const lerp=(a,k)=>{const i=Math.floor(k),j=Math.min(i+1,a.length-1);return a[i]+(a[j]-a[i])*(k-i);};
function draw(force){
  if(!P||!base)return;
  const k=Math.min(t/P.dt,P.n-1.001),ki=Math.floor(k);
  let ev=null;for(const e of P.events){if(e.t<=t)ev=e;else break;}
  if(view3D){draw3D(k,ki);drawSpark(k);if(force||ki!==lastKi){lastKi=ki;hud(ki,ev);}$('scrub').value=Math.round(t/P.raw.dur*1000);return;}
  cx.drawImage(base,0,0);
  if(showObso&&XW){
    const g=new Float32Array(GX*GY),o0=ki*GX*GY;for(let i=0;i<GX*GY;i++)g[i]=P.ctrl[o0+i]/255;
    const ob=window.Threat.obso(g,P.atk,XW,P.ball.x[ki],P.ball.y[ki],GX,GY,PW,PH,OB_TAU);let mx=1e-9;for(const q of ob.v)if(q>mx)mx=q;
    const d=img.data;for(let i=0;i<GX*GY;i++){const o=i*4,p=Math.sqrt(ob.v[i]/mx);d[o]=255;d[o+1]=210-90*p;d[o+2]=30;d[o+3]=Math.round(200*p);}
    ctlg.putImageData(img,0,0);cx.save();if(portrait){cx.translate(0,CH);cx.rotate(-Math.PI/2);}
    cx.imageSmoothingEnabled=true;cx.drawImage(ctl,0,0,PW*S,PH*S);cx.restore();
  }else if(showCtrl){
    const off=ki*GX*GY,d=img.data;
    for(let i=0;i<GX*GY;i++){const o=i*4,q=P.ctrl[off+i],p=q/255;
      d[o]=249+(59-249)*p;d[o+1]=115+(130-115)*p;d[o+2]=22+(246-22)*p;
      d[o+3]=8+Math.abs(2*p-1)*125;}
    ctlg.putImageData(img,0,0);
    cx.save();if(portrait){cx.translate(0,CH);cx.rotate(-Math.PI/2);}
    cx.imageSmoothingEnabled=true;cx.drawImage(ctl,0,0,PW*S,PH*S);cx.restore();
  }
  if(showTrail){
    const L=40;cx.lineWidth=Math.max(1.5,S*.35);cx.lineCap='round';
    for(const p of P.ps){
      const col=p.team===0?'59,130,246':'249,115,22';
      for(let m=Math.max(0,ki-L);m<ki;m++){
        const a=(m-(ki-L))/L;cx.strokeStyle=`rgba(${col},${.05+a*.55})`;
        const [x0,y0]=pt(p.x[m],p.y[m]),[x1,y1]=pt(p.x[m+1],p.y[m+1]);
        cx.beginPath();cx.moveTo(x0,y0);cx.lineTo(x1,y1);cx.stroke();
      }
    }
  }
  if(ev&&ev.type==='PASS'&&ev.to){
    const a=P.ps.find(p=>p.team===ev.team&&p.num===ev.from),b=P.ps.find(p=>p.team===ev.team&&p.num===ev.to);
    if(a&&b){const [x0,y0]=pt(lerp(a.x,k),lerp(a.y,k)),[x1,y1]=pt(lerp(b.x,k),lerp(b.y,k));
      cx.setLineDash([S*.8,S*.6]);cx.strokeStyle='rgba(255,255,255,.75)';cx.lineWidth=Math.max(1.5,S*.25);
      cx.beginPath();cx.moveTo(x0,y0);cx.lineTo(x1,y1);cx.stroke();cx.setLineDash([]);}
  }
  cx.strokeStyle='rgba(255,255,255,.4)';cx.lineWidth=Math.max(1.5,S*.3);cx.beginPath();
  const m0=Math.max(0,ki-30);
  for(let m=m0;m<=ki;m++){const [X,Y]=pt(P.ball.x[m],P.ball.y[m]);m===m0?cx.moveTo(X,Y):cx.lineTo(X,Y);}cx.stroke();
  const r=Math.max(9*DPR,S*1.3);
  if(showShape){
    for(let tm=0;tm<2;tm++){
      const pl=frameView(ki),sh=window.Shape.teamShape(pl,tm,P.gk[tm],P.own[tm]);
      if(sh.hull.length>2){cx.beginPath();sh.hull.forEach((h,i)=>{const [X,Y]=pt(h[0],h[1]);i?cx.lineTo(X,Y):cx.moveTo(X,Y);});cx.closePath();
        cx.fillStyle=tm===0?'rgba(59,130,246,.14)':'rgba(249,115,22,.14)';cx.fill();
        cx.setLineDash([S*.6,S*.5]);cx.strokeStyle=tm===0?'rgba(147,187,253,.85)':'rgba(253,186,116,.85)';cx.lineWidth=Math.max(1.5,S*.2);cx.stroke();cx.setLineDash([]);}
    }
  }
  if(showShape){
    const pl=frameView(ki),vo=window.Shape.voronoi(pl,GX,GY,PW,PH),car=P.carrier?P.carrier[ki]:-1;
    if(car>=0){cx.fillStyle='rgba(255,255,255,.16)';const a0=pt(0,0),a1=pt(PW/GX,0),a2=pt(0,PH/GY),w=Math.abs(a1[0]-a0[0])+Math.abs(a2[0]-a0[0]),h=Math.abs(a1[1]-a0[1])+Math.abs(a2[1]-a0[1]);
      for(let j=0;j<GY;j++)for(let i=0;i<GX;i++)if(vo.owner[j*GX+i]===car){const [X,Y]=pt((i+.5)/GX*PW,(j+.5)/GY*PH);cx.fillRect(X-w*.6,Y-h*.6,w*1.2,h*1.2);}}
    const f=tm=>{const s=window.Shape.teamShape(pl,tm,P.gk[tm],P.own[tm]);return `${tm?'B':'A'}: stretch ${s.stretch.toFixed(1)} m, length/width ${s.lw.toFixed(2)}, hull ${Math.round(s.area)} m², nearest-player space ${Math.round(vo.share[tm]*100)}%`;};
    $('shapeinfo').textContent=f(0)+' | '+f(1)+(car>=0?` | ball carrier's own space ${Math.round(vo.area[car])} m²`:'');
  }
  if(showOff){
    const pl=frameView(ki),o=window.Shape.offside(pl,P.atk,P.ball.x[ki],PW),[x0,y0]=pt(o.x,0),[x1,y1]=pt(o.x,PH);
    cx.setLineDash([S*.9,S*.6]);cx.strokeStyle='rgba(248,113,113,.95)';cx.lineWidth=Math.max(1.5,S*.28);
    cx.beginPath();cx.moveTo(x0,y0);cx.lineTo(x1,y1);cx.stroke();cx.setLineDash([]);
    const passNow=P.events.some(e=>e.type==='PASS'&&e.team===P.atk&&t>=e.t&&t<e.t+.5);
    if(passNow)for(const q of o.beyond){const [X,Y]=pt(P.ps[q].x[ki],P.ps[q].y[ki]);cx.beginPath();cx.arc(X,Y,Math.max(9*DPR,S*1.3)*1.55,0,7);
      cx.strokeStyle='#f87171';cx.lineWidth=Math.max(2,S*.3);cx.stroke();}
  }
  const fr=P.freeAt[ki],car=P.carrier[ki];
  if(showFree&&car>=0&&fr.length){
    const c=P.ps[car],[cx0,cy0]=pt(c.x[ki],c.y[ki]);
    cx.lineWidth=Math.max(1.5,S*.22);
    for(const q of fr){const o=P.ps[q],[x1,y1]=pt(o.x[ki],o.y[ki]);
      cx.setLineDash([S*.5,S*.5]);cx.strokeStyle='rgba(74,222,128,.8)';cx.beginPath();cx.moveTo(cx0,cy0);cx.lineTo(x1,y1);cx.stroke();cx.setLineDash([]);
      cx.beginPath();cx.arc(x1,y1,r*1.55,0,7);cx.strokeStyle='#4ade80';cx.lineWidth=Math.max(2,S*.3);cx.stroke();}
  }
  if(showRuns){
    for(const r of P.runs){
      if(ki<r.k0||ki>r.k1+12)continue;
      const o=P.ps[r.q],e=Math.min(ki,r.k1),[x0,y0]=pt(o.x[r.k0],o.y[r.k0]),[x1,y1]=pt(o.x[e],o.y[e]);
      cx.strokeStyle=r.behind?'#22d3ee':'rgba(34,211,238,.9)';cx.lineWidth=Math.max(2.5,S*(r.behind?.5:.36));cx.setLineDash(r.behind?[]:[S*.5,S*.4]);
      cx.beginPath();cx.moveTo(x0,y0);cx.lineTo(x1,y1);cx.stroke();cx.setLineDash([]);
      const a=Math.atan2(y1-y0,x1-x0),h=S*1.9;cx.beginPath();cx.moveTo(x1,y1);cx.lineTo(x1-h*Math.cos(a-.45),y1-h*Math.sin(a-.45));cx.lineTo(x1-h*Math.cos(a+.45),y1-h*Math.sin(a+.45));cx.closePath();cx.fillStyle=cx.strokeStyle;cx.fill();
    }
  }
  if(showOpt){
    const po=P.passOpts.find(o=>t>=o.t&&t<o.t+1);
    if(po){
      const c=P.ps[po.car],[ax,ay]=pt(c.x[po.k],c.y[po.k]);
      const line=(q,col,dash)=>{const o=P.ps[q],[x1,y1]=pt(o.x[po.k],o.y[po.k]);cx.setLineDash(dash?[S*.5,S*.5]:[]);cx.strokeStyle=col;
        cx.lineWidth=Math.max(2,S*.3);cx.beginPath();cx.moveTo(ax,ay);cx.lineTo(x1,y1);cx.stroke();cx.setLineDash([]);};
      if(po.best&&(!po.played||po.best.q!==po.played.q))line(po.best.q,'#fbbf24',true);
      if(po.played)line(po.played.q,'#fff',false);
    }
  }
  cx.font=`700 ${Math.round(r*.95)}px system-ui,sans-serif`;cx.textAlign='center';cx.textBaseline='middle';
  for(const p of P.ps){
    const [X,Y]=pt(lerp(p.x,k),lerp(p.y,k)),sh=p.team===P.atk&&p.num===P.player;
    if(picked&&picked.team===p.team&&picked.num===p.num){cx.beginPath();cx.arc(X,Y,r*1.9,0,7);cx.strokeStyle='#fbbf24';cx.lineWidth=2.5*DPR;cx.stroke();}
    cx.beginPath();
    if(p.team===0)cx.arc(X,Y,r,0,7);else cx.roundRect(X-r,Y-r,2*r,2*r,r*.3);
    cx.fillStyle=p.team===0?COL.aFill:COL.b;cx.fill();
    cx.lineWidth=sh?3*DPR:1.5*DPR;cx.strokeStyle=sh?'#fff':COL.bg;cx.stroke();
    cx.fillStyle=p.team===0?'#fff':COL.onB;cx.fillText(p.num,X,Y+DPR*.5);
  }
  const [bX,bY]=pt(lerp(P.ball.x,k),lerp(P.ball.y,k));
  cx.beginPath();cx.arc(bX,bY,Math.max(4*DPR,S*.6),0,7);cx.fillStyle='#fff';cx.fill();cx.strokeStyle='#000';cx.lineWidth=DPR;cx.stroke();
  goalLabel();capBar();
  drawSpark(k);
  if(force||ki!==lastKi){lastKi=ki;hud(ki,ev);}
  $('scrub').value=Math.round(t/P.raw.dur*1000);
}
function goalLabel(){
  if(t>=GOAL_AT+.1){cx.fillStyle='rgba(255,255,255,.92)';cx.font=`800 ${Math.round(Math.min(CW,CH)*(P.raw.label.length>6?.08:.12))}px system-ui,sans-serif`;
    cx.fillText(P.raw.label,CW/2,CH*(portrait?.5:.14));}
}
function capBar(){
  if(rec){const cap=`${PLAYS[cur].label} · Team ${PLAYS[cur].team==='Home'?'A':'B'} #${PLAYS[cur].player} · cvcvka5.github.io/football-tracking-viewer`;
    let fs=Math.round(CH*(portrait?.026:.05));
    cx.font=`600 ${fs}px system-ui,sans-serif`;
    while(fs>8&&cx.measureText(cap).width>CW-fs*1.4){fs--;cx.font=`600 ${fs}px system-ui,sans-serif`;}
    cx.fillStyle='rgba(11,16,32,.72)';cx.fillRect(0,CH-fs*1.9,CW,fs*1.9);
    cx.fillStyle='#fff';cx.textAlign='left';cx.textBaseline='middle';
    cx.fillText(cap,fs*.7,CH-fs*.95);cx.textAlign='center';}
}
function drawSpark(k){
  if(!sparkBuf)return;
  sx.clearRect(0,0,sp.width,sp.height);sx.drawImage(sparkBuf,0,0);
  const g=P.sparkGeom,X=g.L+g.pw*k/(P.n-1);
  sx.strokeStyle='#fff';sx.lineWidth=DPR*1.5;sx.beginPath();sx.moveTo(X,g.T);sx.lineTo(X,g.T+g.ph);sx.stroke();
}
function hud(ki,ev){
  const s=P.share[ki];
  $('pc').textContent=`A ${Math.round(s*100)}% · B ${Math.round((1-s)*100)}%`;
  const bar=$('ctrlbar').children;bar[0].style.width=(s*100)+'%';bar[1].style.width=((1-s)*100)+'%';
  const car=P.carrier[ki],fr=P.freeAt[ki];
  $('free').textContent=car<0?'nobody has the ball':fr.length?fr.map(q=>'#'+P.ps[q].num).join(', '):'none';
  $('at').textContent=Math.round(P.box[ki]*100)+'% held by the attackers';
  let extra='';
  const po=showOpt&&P.passOpts.find(o=>t>=o.t&&t<o.t+1);
  if(po){const f=v=>v.score.toFixed(1),pn=q=>'#'+P.ps[q].num,by=o=>o&&o.out?`, goes past ${o.out}`:'';
    if(!po.best)extra=po.played&&po.played.score>0?` · threat value ${f(po.played)}${by(po.played)}`:' · no option that added threat was open';
    else if(po.played&&po.played.q===po.best.q)extra=` · best option (threat value ${f(po.best)}${by(po.best)})`;
    else extra=` · threat value ${po.played?f(po.played)+by(po.played):'0.0'}; best option was ${pn(po.best.q)} (${f(po.best)}${by(po.best)})`;}
  const run=showRuns&&P.runs.find(r=>ki>=r.k0&&ki<=r.k1+12);
  if(run)extra+=` · #${P.ps[run.q].num} runs ${run.gain.toFixed(0)} m forward${run.behind?' in behind the line':''}, ${Math.round(run.open*100)}% open on arrival`;
  $('tick').textContent=(ev?evText(ev):'')+extra;
  const T=P.raw,mt=T.clock-GOAL_AT+t,rel=t-GOAL_AT;
  $('clock').textContent=`Half ${T.period}, ${Math.floor(mt/60)}:${String(Math.floor(mt%60)).padStart(2,'0')} · ${rel<0?(-rel).toFixed(1)+' s before the '+T.label.toLowerCase():'+'+rel.toFixed(1)+' s after the shot'}`;
  $('scrub').setAttribute('aria-valuetext',$('clock').textContent);
}

/* ---------- control ---------- */
function setPlaying(v){playing=v;$('play').textContent=v?'Pause':'Play';}
const KIND_NAMES={goal:'Goals',shot:'Shots',box:'Box entries',turnover:'Balls won'},KIND_ONE={goal:'Goal',shot:'Shot',box:'Box entry',turnover:'Ball won'};
let filterKind='goal',rawCache={},loadSeq=0;
async function fetchPlay(id){
  if(rawCache[id])return rawCache[id];
  const r=await fetch(`data/${MATCH}/plays/${id}.json`);if(!r.ok)throw new Error(r.status);
  return rawCache[id]=await r.json();
}
async function load(i,t0){
  abortClip();
  const seq=++loadSeq,meta=PLAYS[i];
  if(!qpred&&meta.kind!==filterKind){filterKind=meta.kind;renderList();}
  cur=i;markList();
  let nb;
  try{nb=cache[meta.id]||(cache[meta.id]=await build(await fetchPlay(meta.id)));}
  catch(e){if(seq===loadSeq)showError('This play could not be loaded.');return;}
  if(seq!==loadSeq)return;
  $('status').hidden=true;GOAL_AT=nb.raw.at??16;P=nb;
  t=reduce?GOAL_AT:0;lastKi=-1;setPlaying(!reduce);
  const tm=meta.team==='Home'?'A':'B',nth=PLAYS.filter(x=>x.kind===meta.kind).indexOf(meta)+1;
  const msg=`${KIND_ONE[meta.kind]} ${nth}: Team ${tm}, number ${meta.player}, minute ${Math.floor(meta.clock/60)}, after ${P.passes} passes by the team in the ${Math.round(GOAL_AT)} seconds before.`;
  cv.setAttribute('aria-label','Animated top-down pitch. '+msg);$('sr').textContent=msg;
  if(t0!=null&&isFinite(t0)){t=Math.max(0,Math.min(P.raw.dur-.001,t0));setPlaying(false);}
  buildSpark();draw(true);syncHash();
}
function showError(m){$('statusText').textContent=m;$('retry').hidden=false;$('status').hidden=false;}
let USER=null;   /* a game loaded from the visitor's own files: { index, plays, stats } */
async function loadMatch(mid){
  const mine=mid==='user'&&USER;
  let d;
  if(mine)d=USER.index;
  else{
    const r=await fetch(`data/${mid}/plays.json`);if(!r.ok)throw new Error(r.status);
    d=await r.json();if(!Array.isArray(d)||!d.length)throw new Error('empty');
  }
  MATCH=mid;if(window.MatchView)MatchView.setMatch(mid);PLAYS=d;cache={};rawCache={};MSTATS=null;picked=null;$('pinfo').hidden=true;$('avc').hidden=true;
  $('matchview').hidden=!!mine;$('share').disabled=!!mine;$('share').title=mine?'Your own data stays in your browser, so there is no link to share':'';
  if(mine){rawCache=Object.fromEntries(USER.plays.map(p=>[p.id,p]));MSTATS=USER.stats;}
  else fetch(`data/${mid}/match-stats.json`).then(r=>r.ok?r.json():null).then(x=>{if(MATCH===mid)MSTATS=x;}).catch(()=>{});
  clearQuery();setupUI();
}
function startMatch(){   /* first goal, else the first play of whatever there is */
  const i=Math.max(0,PLAYS.findIndex(x=>x.kind==='goal'));
  filterKind=PLAYS[i].kind;renderList();load(i);
}
function setupMatchPicker(){
  const sel=$('match');sel.textContent='';
  for(const m of MATCHES){const o=document.createElement('option');o.value=m.id;o.textContent=m.name;sel.appendChild(o);}
  sel.value=MATCH;sel.hidden=MATCHES.length<2;
  sel.onchange=async()=>{
    try{await loadMatch(sel.value);}catch(e){showError('Could not load that match.');return;}
    startMatch();
  };
}
async function loadXT(){
  try{const r=await fetch('data/xt.json');if(!r.ok)throw 0;XT=await r.json();
    XW=window.Threat.weights(XT,GX,GY);XTF=(x,y)=>window.Threat.xtAt(XT,x,y,PW,PH);}
  catch(e){XT=XW=XTF=null;}   /* without the grid the threat chart stays flat and pass options fall back to metres gained */
}
function init(){
  $('status').hidden=false;$('statusText').textContent='Loading match data…';$('retry').hidden=true;
  fetch('data/matches.json').then(r=>{if(!r.ok)throw new Error(r.status);return r.json();}).then(async list=>{
    if(!Array.isArray(list)||!list.length)throw new Error('empty');
    await loadXT();
    MATCHES=list;
    const h=new URLSearchParams(location.hash.slice(1)),tt=h.get('t');
    /* links without m= are from before there were several matches: they point at sample game 2 */
    const wanted=h.get('m')||(h.get('p')||h.get('g')?'m2':null);
    await loadMatch(MATCHES.some(m=>m.id===wanted)?wanted:(MATCHES.find(m=>m.id==='m2')||MATCHES[0]).id);
    setupMatchPicker();resize();
    let i=PLAYS.findIndex(x=>x.id===h.get('p'));
    if(i<0&&h.get('g'))i=PLAYS.findIndex(x=>x.id==='g'+String(h.get('g')).padStart(2,'0')); /* old links: #g=3 */
    if(i<0)i=Math.max(0,PLAYS.findIndex(x=>x.kind==='goal'));
    load(i,tt!=null&&tt!==''?parseFloat(tt):null);requestAnimationFrame(loop);
  }).catch(()=>showError('Could not load the match data. Check your connection and try again.'));
}
function setupUI(){
  const k=$('kinds');k.textContent='';
  for(const kind of Object.keys(KIND_NAMES)){
    const n=PLAYS.filter(p=>p.kind===kind).length;if(!n)continue;
    const b=document.createElement('button');b.dataset.kind=kind;b.textContent=`${KIND_NAMES[kind]} (${n})`;
    b.onclick=()=>{clearQuery();filterKind=kind;renderList();const first=PLAYS.findIndex(p=>p.kind===kind);if(PLAYS[cur].kind!==kind)load(first);};
    k.appendChild(b);
  }
  renderList();
}
function renderList(){
  document.querySelectorAll('#kinds button').forEach(b=>b.setAttribute('aria-pressed',String(!qpred&&b.dataset.kind===filterKind)));
  const box=$('plays');box.textContent='';let n=0;
  PLAYS.forEach((p,i)=>{
    if(qpred?!qpred(p):p.kind!==filterKind)return;n++;
    const b=document.createElement('button');b.dataset.i=i;b.setAttribute('aria-pressed',String(i===cur));
    const a=document.createElement('span');a.textContent=qpred?`${KIND_ONE[p.kind]} ${p.id.slice(1)}`:`${KIND_ONE[p.kind]} ${n}`;
    const m=document.createElement('span');m.className='meta';m.textContent=`Team ${p.team==='Home'?'A':'B'} · #${p.player} · ${Math.floor(p.clock/60)}'`;
    b.append(a,m);b.onclick=()=>load(i);box.appendChild(b);
  });
}
function markList(){document.querySelectorAll('#plays button').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.i===cur)));}
function loop(now){
  const d=Math.min((now-last)/1000,.1);last=now;
  if(playing&&P){t+=d*(rec?1:speed);if(t>=P.raw.dur){t=P.raw.dur-.001;setPlaying(false);syncHash();}draw(false);}
  if(rec&&P&&!playing){if(!rec.hold)rec.hold=now+800;draw(true);if(now>rec.hold)stopClip();}
  requestAnimationFrame(loop);
}
const toggle=()=>{if(!P||rec)return;if(!playing&&t>=P.raw.dur-.01)t=0;setPlaying(!playing);if(!playing){draw(true);syncHash();}};
$('play').onclick=toggle;
$('restart').onclick=()=>{if(!P||rec)return;t=0;setPlaying(true);draw(true);};
document.querySelectorAll('[data-sp]').forEach(b=>b.onclick=()=>{speed=+b.dataset.sp;document.querySelectorAll('[data-sp]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));});
$('tRuns').onclick=e=>{showRuns=!showRuns;e.currentTarget.setAttribute('aria-pressed',String(showRuns));lastKi=-1;draw(true);};
$('tObso').onclick=e=>{showObso=!showObso;e.currentTarget.setAttribute('aria-pressed',String(showObso));draw(true);};
$('tOpt').onclick=e=>{showOpt=!showOpt;e.currentTarget.setAttribute('aria-pressed',String(showOpt));lastKi=-1;draw(true);};
$('tBall').onclick=e=>{useBall=!useBall;e.currentTarget.setAttribute('aria-pressed',String(useBall));cache={};load(cur,t);};
$('tCtrl').onclick=e=>{showCtrl=!showCtrl;e.currentTarget.setAttribute('aria-pressed',String(showCtrl));draw(true);};
$('tFree').onclick=e=>{showFree=!showFree;e.currentTarget.setAttribute('aria-pressed',String(showFree));draw(true);};
$('tShape').onclick=e=>{showShape=!showShape;$('shapeinfo').hidden=!showShape;e.currentTarget.setAttribute('aria-pressed',String(showShape));draw(true);};
$('tOff').onclick=e=>{showOff=!showOff;e.currentTarget.setAttribute('aria-pressed',String(showOff));draw(true);};
document.querySelectorAll('[data-chart]').forEach(b=>b.onclick=()=>{chartMode=b.dataset.chart;
  document.querySelectorAll('[data-chart]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));if(P){buildSpark();draw(true);}});
sp.onclick=e=>{
  if(!P||rec||!P.sparkGeom)return;
  const r=sp.getBoundingClientRect(),X=(e.clientX-r.left)*sp.width/r.width,g=P.sparkGeom;
  let tt=(X-g.L)/g.pw*P.raw.dur,best=12*DPR;
  for(const [ex,et] of P.evX||[]){const d=Math.abs(ex-X);if(d<best){best=d;tt=et;}}
  t=Math.max(0,Math.min(P.raw.dur-.001,tt));draw(true);syncHash();
};
$('tTrail').onclick=e=>{showTrail=!showTrail;e.currentTarget.setAttribute('aria-pressed',String(showTrail));draw(true);};
$('scrub').oninput=e=>{if(!P)return;t=e.target.value/1000*P.raw.dur;draw(true);};
$('scrub').onchange=syncHash;
$('retry').onclick=init;
function hashFor(){return MATCH==='user'?location.pathname+location.search:`#m=${MATCH}&p=${PLAYS[cur].id}&t=${t.toFixed(1)}`;}
function shareUrl(){return location.href.split('#')[0]+hashFor();}
function syncHash(){if(P)history.replaceState(null,'',hashFor());}
$('share').onclick=async()=>{
  if(!P)return;const u=shareUrl(),b=$('share');
  try{await navigator.clipboard.writeText(u);b.textContent='Link copied';}
  catch(e){b.textContent='Copy failed';window.prompt('Copy this link',u);}
  setTimeout(()=>{b.textContent='Copy link';},1800);
};
const MIMES=['video/mp4;codecs=avc1','video/mp4','video/webm;codecs=vp9','video/webm'];
const clipMime=window.MediaRecorder&&HTMLCanvasElement.prototype.captureStream?MIMES.find(m=>MediaRecorder.isTypeSupported(m)):null;
if(clipMime)$('clip').hidden=false;
function startClip(){
  if(rec||!P||!clipMime)return;
  const mr=new MediaRecorder(cv.captureStream(30),{mimeType:clipMime,videoBitsPerSecond:4e6}),chunks=[],name=`${PLAYS[cur].id}.${clipMime.includes('mp4')?'mp4':'webm'}`;
  mr.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
  mr.onstop=()=>{
    const a=document.createElement('a'),url=URL.createObjectURL(new Blob(chunks,{type:clipMime.split(';')[0]}));
    a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),4000);
  };
  rec={mr,hold:0};t=0;setPlaying(true);$('clip').disabled=true;$('clip').textContent='Recording…';
  draw(true);mr.start(200);
}
function stopClip(){if(!rec)return;const r=rec;rec=null;r.mr.stop();resetClipBtn();draw(true);}
function abortClip(){if(!rec)return;const r=rec;rec=null;r.mr.onstop=null;try{r.mr.stop();}catch(e){}resetClipBtn();}
function resetClipBtn(){$('clip').disabled=false;$('clip').textContent='Save clip';}
$('clip').onclick=startClip;
document.addEventListener('keydown',e=>{
  if(!P||e.ctrlKey||e.metaKey||e.altKey)return;
  const tag=e.target.tagName;
  if(tag==='INPUT'||tag==='TEXTAREA'||tag==='SELECT'||e.target.isContentEditable)return;   // typing in the search box must not control playback
  if(e.code==='Space'&&tag!=='BUTTON'){e.preventDefault();toggle();}
  else if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();t=Math.max(0,Math.min(P.raw.dur-.001,t+(e.key==='ArrowRight'?1:-1)));draw(true);}
});
let lastW=0;
new ResizeObserver(()=>{const w=Math.round(cv.parentElement.getBoundingClientRect().width);if(w&&w!==lastW){lastW=w;if(PLAYS.length)resize();}}).observe(cv.parentElement);
init();


/* ---------- click a player: physical stats for the whole match (pipeline/match_stats.py) ---------- */
function drawAV(av){
  const c=$('avc');
  if(!av){c.hidden=true;return;}
  c.hidden=false;
  const dpr=window.devicePixelRatio||1,w=c.clientWidth,h=150;c.width=w*dpr;c.height=h*dpr;
  const x=c.getContext('2d');x.scale(dpr,dpr);x.clearRect(0,0,w,h);
  const L=34,B=22,T=14,R=10,vm=Math.max(12,av.v0),am=Math.max(6,av.a0+.5),X=v=>L+v/vm*(w-L-R),Y=a=>h-B-a/am*(h-B-T);
  x.font='11px system-ui,sans-serif';x.fillStyle=x.strokeStyle='rgba(255,255,255,.55)';x.lineWidth=1;
  x.beginPath();x.moveTo(L,T);x.lineTo(L,h-B);x.lineTo(w-R,h-B);x.stroke();
  x.fillText('speed m/s',w-R-52,h-6);x.fillText('a m/s²',2,T-3);
  for(let v=0;v<=vm;v+=4)x.fillText(v,X(v)-4,h-B+12);
  x.strokeStyle='rgba(255,255,255,.7)';x.setLineDash([4,3]);x.beginPath();x.moveTo(X(0),Y(av.a0));x.lineTo(X(av.v0),Y(0));x.stroke();x.setLineDash([]);
  x.fillStyle=css.getPropertyValue('--a').trim()||'#6aa0ff';for(const [v,a] of av.pts){x.beginPath();x.arc(X(v),Y(a),3.5,0,7);x.fill();}
  x.fillStyle='rgba(255,255,255,.8)';x.fillText(`a0 ${av.a0} m/s², v0 ${av.v0} m/s (fitted)`,L+6,T+8);
}
function showPlayer(p){
  const box=$('pinfo');
  if(!p){box.hidden=true;$('avc').hidden=true;picked=null;return;}
  picked=p;
  const st=MSTATS&&MSTATS[p.team===0?'Home':'Away'];
  const m=st&&st[p.num],side=p.team===0?'A':'B';
  box.hidden=false;
  box.textContent=m?`Team ${side} #${p.num}: ${m.distance_km} km in ${m.minutes} min, top speed ${m.top_speed_kmh} km/h, `
    +`${m.sprints} sprints (${m.sprint_s} s above 25 km/h)`
    +(m.kj_per_kg!=null?`, metabolic load ${m.kj_per_kg} kJ/kg, ${m.hmld_m} m above 20 W/kg (${m.hmld_pct}% of the time)`:'')
    +`. Whole match, from the tracking data.`
    :`Team ${side} #${p.num}: no whole-match stats for this player.`;
  drawAV(m&&m.av);
  draw(true);
}
$('pitch').addEventListener('click',e=>{
  if(!P)return;
  if(view3D){if(!dragged3D)toggle();return;}
  const r=$('pitch').getBoundingClientRect(),X=(e.clientX-r.left)*(CW/r.width),Y=(e.clientY-r.top)*(CH/r.height);
  const k=Math.max(0,Math.min(P.n-1,Math.round(t/P.dt)));
  let best=null,bd=Math.max(18*DPR,S*3);
  for(const p of P.ps){const [x,y]=pt(p.x[k],p.y[k]),d=Math.hypot(x-X,y-Y);if(d<bd){bd=d;best=p;}}
  if(!best){toggle();return;}
  showPlayer(picked&&picked.team===best.team&&picked.num===best.num?null:best);
});



/* ---------- search (lib/query.js) ---------- */
function clearQuery(){qpred=null;$('qs').value='';$('qmsg').textContent='';$('qans').hidden=true;}
const qcache={};
async function matchJSON(name){const k=MATCH+'/'+name;if(k in qcache)return qcache[k];if(MATCH==='user')return null;
  try{const r=await fetch(`data/${MATCH}/${name}.json`);qcache[k]=r.ok?await r.json():null;}catch(e){qcache[k]=null;}return qcache[k];}
async function askQuestion(text){
  const mid=MATCH,data={stats:MSTATS};
  for(const n of ['network','missed','timeline','pressing'])data[n]=await matchJSON(n);
  if(!data.stats)data.stats=await matchJSON('match-stats');
  if(mid!==MATCH)return;
  const a=window.MatchQuestions.answer(text,data),box=$('qans');
  qpred=null;renderList();box.hidden=false;box.replaceChildren();
  const h=document.createElement('h3');h.textContent=a.title;box.append(h);
  if(a.rows.length){const ol=document.createElement('ol');
    for(const r of a.rows){const li=document.createElement('li');li.append(`${r.label}: ${r.value}`);
      if(r.play){const i=PLAYS.findIndex(p=>p.id===r.play);if(i>=0){const b=document.createElement('button');b.textContent='Open play';b.onclick=()=>load(i);li.append(b);}}
      ol.append(li);}
    box.append(ol);}
  if(a.note){const n=document.createElement('p');n.className='note';n.textContent=a.note;box.append(n);}
  $('qmsg').textContent=a.ok?'Answered from numbers computed for this match (no language model).':'';
}
$('qform').addEventListener('submit',e=>{
  e.preventDefault();
  const text=$('qs').value.trim();
  if(!text){clearQuery();renderList();return;}
  if(window.MatchQuestions.looksLikeQuestion(text)){askQuestion(text);return;}
  $('qans').hidden=true;
  const q=PlayQuery.parse(text);
  if(!q.ok){
    qpred=null;renderList();
    $('qmsg').textContent=q.unknown.length?`I don't know: ${q.unknown.join(' ')}. I understand: ${PlayQuery.HELP}.`:`Nothing to search for. I understand: ${PlayQuery.HELP}.`;
    return;
  }
  qpred=q.pred;renderList();
  const hits=PLAYS.filter(q.pred);
  $('qmsg').textContent=`${hits.length} of ${PLAYS.length} plays in this match: ${q.desc}.`;
  if(hits.length&&!q.pred(PLAYS[cur]))load(PLAYS.indexOf(hits[0]));
});
$('qs').addEventListener('keydown',e=>{if(e.key==='Escape'){clearQuery();renderList();}});

/* the timeline in the match overview jumps to a play */
window.jumpToPlay=id=>{const i=PLAYS.findIndex(p=>p.id===id);if(i>=0)load(i);};


/* ---------- load your own game (lib/ingest.js, run in ingest-worker.js) ---------- */
(function(){
  const msg=$('ownmsg'),drop=$('drop'),input=$('ownfiles');
  let worker=null;
  function say(text,err){msg.textContent=text;msg.classList.toggle('err',!!err);}
  function read(files){
    files=[...files];if(!files.length)return;
    if(worker)worker.terminate();
    if(!window.Worker){say('This browser cannot run the file reader.',true);return;}
    worker=new Worker('ingest-worker.js');
    say('Reading files…');
    worker.onmessage=async e=>{
      const m=e.data;
      if(m.type==='progress')say(m.text);
      else if(m.type==='error'){say(m.message,true);worker.terminate();worker=null;}
      else if(m.type==='done'){
        worker.terminate();worker=null;
        USER={plays:m.plays,stats:m.stats,index:Ingest.indexOf(m.plays)};
        if(!MATCHES.some(x=>x.id==='user'))MATCHES.push({id:'user',name:'Your data'});
        setupMatchPicker();$('match').value='user';
        await loadMatch('user');startMatch();
        const by=k=>m.plays.filter(p=>p.kind===k).length;
        say(`Loaded ${m.minutes} minutes: ${m.plays.length} plays (${by('goal')} goals, ${by('shot')} shots, ${by('box')} box entries, ${by('turnover')} balls won)`+(m.skipped?`, ${m.skipped} skipped for missing ball data`:'')+'. Shown under "Your data".'+(m.note?' '+m.note:''));
      }
    };
    worker.onerror=()=>{say('The file reader failed. Try again with the three CSV files of one game.',true);worker=null;};
    worker.postMessage({files});
  }
  input.addEventListener('change',()=>{read(input.files);input.value='';});
  for(const ev of ['dragenter','dragover'])drop.addEventListener(ev,e=>{e.preventDefault();drop.classList.add('over');});
  for(const ev of ['dragleave','drop'])drop.addEventListener(ev,e=>{e.preventDefault();drop.classList.remove('over');});
  drop.addEventListener('drop',e=>read(e.dataTransfer.files));
})();
