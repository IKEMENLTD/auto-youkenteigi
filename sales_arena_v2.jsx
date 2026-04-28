import { useState, useRef, useEffect, useCallback } from "react";

// ═══════════════════════════════════════════════
//  SVG ICONS (no emojis)
// ═══════════════════════════════════════════════

function IconSword({ size = 16, color = "currentColor" }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round"><path d="M14.5 17.5L3 6V3h3l11.5 11.5"/><path d="M13 19l6-6"/><path d="M16 16l4 4"/><path d="M19 21l2-2"/></svg>;
}
function IconMap({ size = 16, color = "currentColor" }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round"><polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"/><line x1="8" y1="2" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="22"/></svg>;
}
function IconChart({ size = 16, color = "currentColor" }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round"><path d="M18 20V10"/><path d="M12 20V4"/><path d="M6 20v-6"/></svg>;
}
function IconUser({ size = 16, color = "currentColor" }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>;
}
function IconCrown({ size = 16, color = "currentColor" }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill={color} stroke="none"><path d="M2 20h20L19 8l-5 5-2-7-2 7-5-5L2 20z"/></svg>;
}
function IconTarget({ size = 16, color = "currentColor" }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg>;
}
function IconZap({ size = 16, color = "currentColor" }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill={color} stroke="none"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>;
}
function IconMegaphone({ size = 16, color = "currentColor" }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round"><path d="M3 11l18-5v12L3 13v-2z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/></svg>;
}
function IconChair({ size = 16, color = "currentColor" }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round"><path d="M19 9V6a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v3"/><path d="M3 11v5a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5a2 2 0 0 0-4 0v2H7v-2a2 2 0 0 0-4 0z"/><path d="M5 18v2"/><path d="M19 18v2"/></svg>;
}
function IconHandshake({ size = 16, color = "currentColor" }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round"><path d="M20.5 11.5L17 8l-4 1-3-3-6 6 3 3 3-1 2 2 3-1 3 3z"/><path d="M2 14l4 4"/><path d="M18 6l4 4"/></svg>;
}
function IconCheck({ size = 16, color = "currentColor" }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="3" strokeLinecap="round"><polyline points="20 6 9 17 4 12"/></svg>;
}
function IconArrowUp({ size = 16, color = "currentColor" }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round"><path d="M12 19V5"/><polyline points="5 12 12 5 19 12"/></svg>;
}
function IconShield({ size = 16, color = "currentColor" }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>;
}
function IconTrendUp({ size = 16, color = "currentColor" }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round"><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/></svg>;
}

// ═══════════════════════════════════════════════
//  CANVAS CHARACTER SYSTEM — 3D-shaded pixel art
// ═══════════════════════════════════════════════

const PALETTES = {
  catcher: {
    outline:"#12080a",skinH:"#FFE8CC",skinM:"#F2C89A",skinD:"#C99A6B",
    hairH:"#5C3A1E",hairM:"#3D2410",hairD:"#221208",
    topH:"#3AAFFF",topM:"#1E8FDF",topD:"#1060A0",
    botH:"#3A5A8F",botM:"#2A4570",botD:"#1A3050",
    goldH:"#FFE94D",goldM:"#FFD700",goldD:"#BFA000",
    shoeH:"#555",shoeM:"#333",eyeW:"#fff",eyeP:"#111830",
    blush:"#FFBBAA",mouth:"#C44",aura:"rgba(74,144,217,0.15)",auraLine:"#4A90D9"
  },
  closer: {
    outline:"#10050a",skinH:"#FFE8CC",skinM:"#F2C89A",skinD:"#C99A6B",
    hairH:"#333",hairM:"#1A1A1A",hairD:"#080808",
    topH:"#FF3838",topM:"#CC1111",topD:"#880000",
    botH:"#5A3040",botM:"#3D1C28",botD:"#2A0E18",
    goldH:"#FFE94D",goldM:"#FFD700",goldD:"#BFA000",
    shoeH:"#444",shoeM:"#222",eyeW:"#fff",eyeP:"#111830",
    blush:"#FFBBAA",mouth:"#C44",aura:"rgba(220,20,60,0.12)",auraLine:"#DC143C"
  },
  strongCloser: {
    outline:"#0a0510",skinH:"#FFE8CC",skinM:"#F2C89A",skinD:"#C99A6B",
    hairH:"#E0E0E0",hairM:"#B0B0B0",hairD:"#808080",
    topH:"#7733CC",topM:"#5511AA",topD:"#330077",
    botH:"#443366",botM:"#2E1E4A",botD:"#1C0E30",
    goldH:"#FFE94D",goldM:"#FFD700",goldD:"#BFA000",
    shoeH:"#444",shoeM:"#1E1E1E",eyeW:"#fff",eyeP:"#330011",
    blush:"#FFBBAA",mouth:"#C44",aura:"rgba(155,89,182,0.15)",auraLine:"#9B59B6"
  },
  director: {
    outline:"#080808",skinH:"#FFE8CC",skinM:"#F2C89A",skinD:"#C99A6B",
    hairH:"#5C3A1E",hairM:"#3D2410",hairD:"#221208",
    topH:"#444",topM:"#2A2A2A",topD:"#151515",
    botH:"#3A3A3A",botM:"#252525",botD:"#121212",
    goldH:"#FFE94D",goldM:"#FFD700",goldD:"#BFA000",
    shoeH:"#333",shoeM:"#111",eyeW:"#fff",eyeP:"#111830",
    blush:"#FFBBAA",mouth:"#C44",aura:"rgba(255,215,0,0.12)",auraLine:"#FFD700"
  }
};

function drawCharBody(ctx, s, pal, evo, blink, frame) {
  const r = (x,y,w,h,c) => { if(y<-2)return; ctx.fillStyle=c; ctx.fillRect(Math.round(x*s),Math.round(y*s),Math.round(w*s),Math.round(h*s)); };
  const p = (x,y,c) => r(x,y,1,1,c);
  const OL = pal.outline;

  // Hair
  r(5,0,6,1,pal.hairM); r(4,1,8,1,pal.hairM); r(3,2,10,1,pal.hairM);
  r(5,0,3,1,pal.hairH); r(4,1,3,1,pal.hairH); r(3,2,3,1,pal.hairH);
  r(10,1,2,1,pal.hairD); r(11,2,2,1,pal.hairD);
  r(3,3,1,2,pal.hairM); p(3,3,pal.hairH); r(12,3,1,2,pal.hairM); p(12,4,pal.hairD);
  p(4,0,OL); p(11,0,OL); p(3,1,OL); p(12,1,OL); p(2,2,OL); p(13,2,OL); p(2,3,OL); p(13,3,OL); p(2,4,OL); p(13,4,OL);

  // Face
  r(4,3,8,5,pal.skinM); r(4,3,5,1,pal.skinH); r(4,4,2,3,pal.skinH); r(10,4,2,3,pal.skinD); r(5,7,6,1,pal.skinD);

  // Eyes
  if (!blink) {
    r(5,4,2,2,pal.eyeW); r(9,4,2,2,pal.eyeW);
    p(5,4,"#e8e8e8"); p(6,4,"#ddd"); p(9,4,"#e8e8e8"); p(10,4,"#ddd");
    p(6,4,pal.eyeP); p(6,5,pal.eyeP); p(10,4,pal.eyeP); p(10,5,pal.eyeP);
    p(5,4,"#ffffff"); p(9,4,"#ffffff");
  } else {
    r(5,5,2,1,pal.eyeP); r(9,5,2,1,pal.eyeP);
  }
  p(4,5,pal.blush); p(11,5,pal.blush);
  r(7,6,2,1,pal.mouth); p(7,6,"#d85555");

  // Neck
  r(6,7,4,1,pal.skinM); p(6,7,pal.skinH); p(9,7,pal.skinD);

  // Torso
  r(4,8,8,5,pal.topM); r(4,8,3,4,pal.topH); r(10,9,2,4,pal.topD); r(5,12,6,1,pal.topD);
  r(5,8,6,1,pal.topH); p(5,8,pal.topM); p(10,8,pal.topD);

  // Arms
  const ao = frame===1?1:0;
  r(3,9,1,3+ao,pal.topH); p(3,9,pal.topM); p(3,11+ao,pal.skinH);
  r(12,9,1,3,pal.topD); p(12,9,pal.topM); p(12,11,pal.skinD);
  p(2,9,OL); p(2,10,OL); p(2,11+ao,OL); p(13,9,OL); p(13,10,OL); p(13,11,OL); p(3,12+ao,OL); p(12,12,OL);

  // Gold accents by evolution
  if (evo>=1) { r(6,10,4,1,pal.goldM); p(6,10,pal.goldH); }
  if (evo>=2) { r(4,8,1,2,pal.goldM); r(11,8,1,2,pal.goldM); p(4,8,pal.goldH); p(11,8,pal.goldD); r(7,9,2,1,pal.goldH); r(7,10,2,1,pal.goldM); r(7,11,2,1,pal.goldD); }
  if (evo>=3) {
    p(6,-1,pal.goldH); p(7,-1,pal.goldM); p(8,-1,pal.goldM); p(9,-1,pal.goldH); p(7,-2,pal.goldH); p(8,-2,pal.goldH);
    r(2,8,1,6,pal.topD+"88"); r(13,8,1,6,pal.topD+"88");
    r(6,9,4,3,pal.goldM); r(6,9,2,2,pal.goldH); r(8,11,2,1,pal.goldD); p(7,10,"#fff8");
  }

  // Belt
  r(4,12,8,1,pal.goldD); p(4,12,pal.goldM); p(7,12,pal.goldH); p(8,12,pal.goldH);

  // Legs
  r(5,13,6,4,pal.botM); r(5,13,3,4,pal.botH); r(9,13,2,4,pal.botD); r(7,14,2,3,pal.botD+"55");
  p(4,13,OL); p(11,13,OL); p(4,14,OL); p(11,14,OL); p(4,15,OL); p(11,15,OL); p(4,16,OL); p(11,16,OL);

  // Shoes
  r(4,17,3,2,pal.shoeM); r(9,17,3,2,pal.shoeM); r(4,17,2,1,pal.shoeH); r(9,17,2,1,pal.shoeH);
  p(3,17,OL); p(7,17,OL); p(3,18,OL); p(7,18,OL); p(8,17,OL); p(12,17,OL); p(8,18,OL); p(12,18,OL);

  if (evo>=2) { p(4,17,pal.goldD); p(9,17,pal.goldD); }
  if (evo>=3) { r(4,17,3,1,pal.goldM); r(9,17,3,1,pal.goldM); p(4,17,pal.goldH); p(9,17,pal.goldH); }
}

function drawShadow(ctx, s, alpha) {
  ctx.fillStyle=`rgba(0,0,0,${alpha})`; ctx.beginPath(); ctx.ellipse(8*s,19.5*s,4.5*s,1.2*s,0,0,Math.PI*2); ctx.fill();
}

function drawAura(ctx, s, pal, time) {
  for (let i=1;i<=3;i++) {
    const pulse=Math.sin(time*0.002+i*0.8)*0.15+0.85;
    const rad=(6+i*3)*s*pulse;
    ctx.strokeStyle=pal.auraLine+Math.round(40-i*10).toString(16).padStart(2,"0");
    ctx.lineWidth=1; ctx.beginPath(); ctx.ellipse(8*s,10*s,rad,rad*1.2,0,0,Math.PI*2); ctx.stroke();
  }
  const g=ctx.createRadialGradient(8*s,10*s,0,8*s,10*s,12*s);
  g.addColorStop(0,pal.aura); g.addColorStop(1,"transparent"); ctx.fillStyle=g; ctx.fillRect(0,0,16*s,22*s);
}

function Character({ role="closer", evo=1, size=6, glow=false, animate=true, style:st={} }) {
  const ref=useRef(null), anim=useRef(null), state=useRef({blink:false,frame:0,bt:0,ft:0});
  const pal=PALETTES[role]||PALETTES.closer;
  const W=16*size, H=22*size;
  const dpr=typeof window!=="undefined"?(window.devicePixelRatio||1):1;

  const draw=useCallback((time)=>{
    const c=ref.current; if(!c)return; const ctx=c.getContext("2d"); ctx.imageSmoothingEnabled=false;
    const s=state.current;
    if(animate){
      if(time-s.bt>3500+Math.random()*2000){s.blink=true;s.bt=time;setTimeout(()=>{s.blink=false;},150);}
      if(time-s.ft>1200){s.frame=s.frame===0?1:0;s.ft=time;}
    }
    const bob=animate?Math.sin(time*0.003)*1.5*size:0;
    const ss=animate?1-Math.sin(time*0.003)*0.08:1;
    ctx.clearRect(0,0,c.width,c.height); ctx.save(); ctx.scale(dpr,dpr);
    if(glow)drawAura(ctx,size,pal,time);
    ctx.save(); ctx.translate(0,2*size); ctx.scale(ss,1); ctx.translate((1-ss)*W/2,0); drawShadow(ctx,size,0.25); ctx.restore();
    ctx.save(); ctx.translate(0,bob); drawCharBody(ctx,size,pal,evo,s.blink,s.frame); ctx.restore();
    ctx.restore();
    if(animate)anim.current=requestAnimationFrame(draw);
  },[size,pal,evo,glow,animate,dpr,W]);

  useEffect(()=>{
    if(animate){state.current.bt=performance.now();state.current.ft=performance.now();anim.current=requestAnimationFrame(draw);}else{draw(0);}
    return()=>{if(anim.current)cancelAnimationFrame(anim.current);};
  },[draw,animate]);

  return <canvas ref={ref} width={W*dpr} height={(H+4*size)*dpr} style={{width:W,height:H+4*size,imageRendering:"pixelated",display:"block",...st}}/>;
}

function MiniCharacter({ role="closer", evo=1, size=2 }) {
  return <Character role={role} evo={evo} size={size} glow={false} animate={false} style={{display:"inline-block"}}/>;
}

// ═══════════════════════════════════════════════
//  DATA
// ═══════════════════════════════════════════════

const ROLES={catcher:{name:"キャッチー",title:"スカウト",color:"#4A90D9",mult:1},closer:{name:"クローザー",title:"交渉家",color:"#DC143C",mult:1.5},strongCloser:{name:"強クローザー",title:"剣士",color:"#9B59B6",mult:3},director:{name:"ディレクター",title:"指揮官",color:"#FFD700",mult:2}};
const TITLES_LIST=[{min:0,name:"新人"},{min:5,name:"見習い"},{min:10,name:"一人前"},{min:18,name:"ベテラン"},{min:25,name:"エース"},{min:35,name:"交渉の魔術師"}];
const BRANCHES=["東京本部","大阪支部","名古屋支部","福岡支部","仙台支部","札幌支部"];
const TEAM_DATA=[
  {name:"田中 翔太",role:"catcher",level:8,voice:28,seat:5,deal:1,branch:0},
  {name:"山本 健太",role:"closer",level:12,voice:15,seat:9,deal:3,branch:0},
  {name:"佐藤 美咲",role:"closer",level:15,voice:20,seat:11,deal:4,branch:1},
  {name:"鈴木 大輔",role:"strongCloser",level:18,voice:12,seat:8,deal:5,branch:1},
  {name:"高橋 あゆみ",role:"catcher",level:6,voice:32,seat:4,deal:0,branch:2},
  {name:"渡辺 陸",role:"closer",level:10,voice:18,seat:7,deal:2,branch:2},
  {name:"伊藤 蓮",role:"strongCloser",level:20,voice:10,seat:6,deal:6,branch:3},
  {name:"中村 優希",role:"catcher",level:5,voice:25,seat:3,deal:1,branch:3},
  {name:"小林 颯",role:"closer",level:9,voice:22,seat:8,deal:2,branch:4},
  {name:"加藤 莉子",role:"director",level:22,voice:8,seat:5,deal:3,branch:5},
];

const calcScore=(v,s,d)=>Math.round(v*1+s*1.5+d*3);
const getTitle=(level)=>[...TITLES_LIST].reverse().find(t=>level>=t.min)?.name||"新人";
const getEvo=(level)=>level>=18?3:level>=10?2:1;

// ═══════════════════════════════════════════════
//  TOKENS
// ═══════════════════════════════════════════════

const C={bg:"#0C0C0E",surface:"#161619",border:"#2A2A30",red:"#DC143C",gold:"#FFD700",blue:"#4A90D9",yellow:"#F1C40F",green:"#2ECC71",purple:"#9B59B6",text:"#E8E8EC",textMid:"#888890",textDim:"#555560",gradientFire:"linear-gradient(180deg, #FFD700 0%, #FF6B00 50%, #DC143C 100%)"};
const FN="'Orbitron', monospace";

// ═══════════════════════════════════════════════
//  UI COMPONENTS
// ═══════════════════════════════════════════════

function XPBar({current,max,color=C.red,height=6}){
  return <div style={{width:"100%",height,background:"#0a0a0c",borderRadius:height/2,overflow:"hidden",border:"1px solid #222"}}>
    <div style={{width:`${Math.min(100,(current/max)*100)}%`,height:"100%",borderRadius:height/2,transition:"width 0.6s cubic-bezier(.4,0,.2,1)",background:`linear-gradient(90deg,${color}cc,${color})`,boxShadow:`0 0 8px ${color}44`}}/>
  </div>;
}

function KPICounter({label,icon,value,target,color,onIncrement}){
  const[flash,setFlash]=useState(false);const[pops,setPops]=useState([]);
  const click=()=>{onIncrement();setFlash(true);setPops(p=>[...p,Date.now()]);setTimeout(()=>setFlash(false),350);setTimeout(()=>setPops(p=>p.slice(1)),600);};
  return <div onClick={click} style={{background:flash?`${color}12`:C.surface,border:`1px solid ${flash?color+"66":C.border}`,borderRadius:14,padding:"14px 8px 10px",textAlign:"center",cursor:"pointer",transition:"all 0.25s",position:"relative",overflow:"hidden",flex:1,minWidth:0,transform:flash?"scale(0.97)":"scale(1)"}}>
    {pops.map(id=><div key={id} style={{position:"absolute",top:4,left:"50%",transform:"translateX(-50%)",color,fontSize:14,fontWeight:900,fontFamily:FN,animation:"floatUp 0.6s ease-out forwards",pointerEvents:"none"}}>+1</div>)}
    <div style={{display:"flex",alignItems:"center",justifyContent:"center",gap:4,marginBottom:6}}>
      <span style={{color:color+"aa",display:"flex"}}>{icon}</span>
      <span style={{fontSize:10,color:C.textDim,letterSpacing:1}}>{label}</span>
    </div>
    <div style={{fontSize:30,fontWeight:900,color,fontFamily:FN,lineHeight:1}}>{value}</div>
    <div style={{fontSize:9,color:C.textDim,margin:"6px 0 4px"}}>TARGET {target}</div>
    <XPBar current={value} max={target} color={color}/>
  </div>;
}

function MissionCard({text,current,target,done}){
  return <div style={{display:"flex",alignItems:"center",gap:10,padding:"10px 14px",background:done?"#0E1E0E":C.surface,borderRadius:10,border:`1px solid ${done?C.green+"44":C.border}`}}>
    <div style={{width:24,height:24,borderRadius:"50%",display:"flex",alignItems:"center",justifyContent:"center",background:done?C.green:"#282830",flexShrink:0}}>
      {done?<IconCheck size={13} color="#fff"/>:<IconTarget size={12} color={C.textDim}/>}
    </div>
    <div style={{flex:1,fontSize:12,color:done?C.green:C.text,fontWeight:done?600:400}}>{text}</div>
    <div style={{fontSize:13,fontWeight:700,fontFamily:FN,color:done?C.green:C.gold,flexShrink:0}}>{current}/{target}</div>
  </div>;
}

function RankRow({rank,name,role,level,score,isMe}){
  const medals=[C.gold,"#C0C0C0","#CD7F32"];
  return <div style={{display:"flex",alignItems:"center",gap:8,padding:"8px 12px",background:isMe?"#1a0e10":"transparent",borderRadius:8,border:isMe?`1px solid ${C.red}22`:"1px solid transparent"}}>
    <div style={{width:26,height:26,borderRadius:"50%",display:"flex",alignItems:"center",justifyContent:"center",background:rank<=3?medals[rank-1]:"#282830",color:rank<=3?"#0a0a0a":C.textDim,fontSize:11,fontWeight:900,flexShrink:0}}>{rank}</div>
    <div style={{flexShrink:0,width:28,display:"flex",justifyContent:"center",alignItems:"flex-end"}}><MiniCharacter role={role} evo={getEvo(level||5)} size={1.6}/></div>
    <div style={{flex:1,minWidth:0}}>
      <div style={{fontSize:12,fontWeight:600,color:C.text,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{name} {isMe&&<span style={{fontSize:9,color:C.red,fontWeight:700}}>YOU</span>}</div>
      <div style={{fontSize:10,color:ROLES[role]?.color||C.textDim}}>{ROLES[role]?.name}</div>
    </div>
    <div style={{fontSize:16,fontWeight:900,color:C.gold,fontFamily:FN,flexShrink:0}}>{score}</div>
  </div>;
}

function SH({icon,label}){
  return <div style={{display:"flex",alignItems:"center",gap:6,marginBottom:10}}>
    <span style={{color:C.gold,display:"flex"}}>{icon}</span>
    <span style={{fontSize:12,fontWeight:700,color:C.gold,letterSpacing:3,textTransform:"uppercase"}}>{label}</span>
  </div>;
}

// ═══════════════════════════════════════════════
//  SCREENS
// ═══════════════════════════════════════════════

function HomeScreen({player,kpi,setKpi,team}){
  const score=calcScore(kpi.voice,kpi.seat,kpi.deal);
  const all=[...team.map(t=>({...t,score:calcScore(t.voice,t.seat,t.deal)})),{name:"あなた",role:player.role,level:player.level,score,isMe:true}].sort((a,b)=>b.score-a.score);
  const myRank=all.findIndex(s=>s.isMe)+1;
  return <div style={{paddingBottom:90}}>
    <div style={{display:"flex",alignItems:"center",gap:14,padding:"16px 18px 10px",background:"linear-gradient(180deg,#120608 0%,#0C0C0E 100%)"}}>
      <div style={{flexShrink:0}}><Character role={player.role} evo={getEvo(player.level)} size={3.5} glow={false} animate={true}/></div>
      <div style={{flex:1,minWidth:0}}>
        <div style={{fontSize:15,fontWeight:700,color:C.text}}>{player.name}</div>
        <div style={{fontSize:11,color:ROLES[player.role]?.color,marginTop:2}}>{getTitle(player.level)} ── Lv.{player.level}</div>
        <div style={{marginTop:6}}><XPBar current={player.xp} max={100} color={ROLES[player.role]?.color}/><div style={{fontSize:9,color:C.textDim,marginTop:3}}>XP {player.xp} / 100</div></div>
      </div>
      <div style={{textAlign:"center",flexShrink:0}}><div style={{fontSize:9,color:C.textDim,letterSpacing:1}}>RANK</div><div style={{fontSize:24,fontWeight:900,color:C.gold,fontFamily:FN}}>#{myRank}</div></div>
    </div>

    <div style={{margin:"14px 18px",padding:"24px 16px",textAlign:"center",background:"linear-gradient(135deg,#1a0405 0%,#0C0C0E 50%,#1a0405 100%)",border:`1px solid ${C.red}33`,borderRadius:18,position:"relative",overflow:"hidden"}}>
      <div style={{position:"absolute",inset:0,opacity:0.04,pointerEvents:"none",background:"repeating-linear-gradient(0deg,transparent,transparent 2px,#DC143C 2px,#DC143C 3px)"}}/>
      <div style={{fontSize:10,color:C.red,letterSpacing:6,fontWeight:700,marginBottom:6}}>BATTLE POWER</div>
      <div style={{fontSize:56,fontWeight:900,fontFamily:FN,lineHeight:1,background:C.gradientFire,WebkitBackgroundClip:"text",WebkitTextFillColor:"transparent",filter:`drop-shadow(0 0 24px ${C.red}55)`}}>{score}</div>
      <div style={{display:"flex",justifyContent:"center",gap:16,marginTop:10}}>
        {[{l:"声がけ",v:kpi.voice,c:C.blue},{l:"着座",v:kpi.seat,c:C.yellow},{l:"成約",v:kpi.deal,c:C.red}].map((k,i)=>
          <span key={i} style={{fontSize:11,color:k.c}}><span style={{color:C.textDim}}>{k.l}</span> <strong>{k.v}</strong></span>
        )}
      </div>
    </div>

    <div style={{display:"flex",gap:8,padding:"0 18px",marginBottom:18}}>
      <KPICounter label="声がけ" value={kpi.voice} target={30} color={C.blue} icon={<IconMegaphone size={13}/>} onIncrement={()=>setKpi(p=>({...p,voice:p.voice+1}))}/>
      <KPICounter label="着座" value={kpi.seat} target={10} color={C.yellow} icon={<IconChair size={13}/>} onIncrement={()=>setKpi(p=>({...p,seat:p.seat+1}))}/>
      <KPICounter label="成約" value={kpi.deal} target={3} color={C.red} icon={<IconHandshake size={13}/>} onIncrement={()=>setKpi(p=>({...p,deal:p.deal+1}))}/>
    </div>

    <div style={{padding:"0 18px",marginBottom:18}}>
      <SH icon={<IconTarget size={14}/>} label="Today's Mission"/>
      <div style={{display:"flex",flexDirection:"column",gap:6}}>
        <MissionCard text="声がけ 30件達成" current={kpi.voice} target={30} done={kpi.voice>=30}/>
        <MissionCard text="着座 10件達成" current={kpi.seat} target={10} done={kpi.seat>=10}/>
        <MissionCard text="成約 3件達成" current={kpi.deal} target={3} done={kpi.deal>=3}/>
      </div>
    </div>

    <div style={{padding:"0 18px"}}>
      <SH icon={<IconCrown size={14}/>} label="Ranking"/>
      <div style={{background:C.surface,borderRadius:14,border:`1px solid ${C.border}`,overflow:"hidden"}}>
        {all.slice(0,6).map((s,i)=><RankRow key={i} rank={i+1} name={s.name} role={s.role} level={s.level} score={s.score} isMe={s.isMe}/>)}
      </div>
    </div>
  </div>;
}

function BranchScreen({team}){
  const[expanded,setExpanded]=useState(null);
  const bd=BRANCHES.map((name,idx)=>{const m=team.filter(t=>t.branch===idx);return{name,idx,members:m,tv:m.reduce((s,x)=>s+x.voice,0),ts:m.reduce((s,x)=>s+x.seat,0),td:m.reduce((s,x)=>s+x.deal,0),score:m.reduce((s,x)=>s+calcScore(x.voice,x.seat,x.deal),0)};}).sort((a,b)=>b.score-a.score);
  const mx=Math.max(...bd.map(b=>b.score),1);
  return <div style={{paddingBottom:90}}>
    <div style={{padding:"16px 18px 6px"}}><SH icon={<IconMap size={14}/>} label="拠点ダッシュボード"/><div style={{fontSize:11,color:C.textDim,marginBottom:12}}>全国6拠点のリアルタイムKPI比較</div></div>
    <div style={{padding:"0 18px",display:"flex",flexDirection:"column",gap:8}}>
      {bd.map((b,rank)=>{const top=rank===0;return <div key={b.idx} onClick={()=>setExpanded(expanded===b.idx?null:b.idx)} style={{cursor:"pointer"}}>
        <div style={{background:top?"linear-gradient(135deg,#1a1a05,#161619)":C.surface,border:`1px solid ${top?C.gold+"33":C.border}`,borderRadius:14,padding:16}}>
          <div style={{display:"flex",alignItems:"center",gap:10}}>
            <div style={{width:30,height:30,borderRadius:"50%",display:"flex",alignItems:"center",justifyContent:"center",background:rank===0?C.gold:rank===1?"#C0C0C0":rank===2?"#CD7F32":"#282830",color:rank<3?"#0a0a0a":C.textDim,fontSize:13,fontWeight:900}}>{rank+1}</div>
            <div style={{flex:1}}><div style={{fontSize:14,fontWeight:700,color:C.text}}>{b.name}</div><div style={{fontSize:10,color:C.textDim}}>{b.members.length} members</div></div>
            <div style={{fontSize:24,fontWeight:900,color:C.gold,fontFamily:FN}}>{b.score}</div>
          </div>
          <div style={{margin:"10px 0",height:5,background:"#0a0a0c",borderRadius:3,overflow:"hidden"}}><div style={{width:`${(b.score/mx)*100}%`,height:"100%",borderRadius:3,background:top?"linear-gradient(90deg,#FFD700,#FF6B00)":`linear-gradient(90deg,${C.red}cc,${C.red}88)`,transition:"width 1s ease"}}/></div>
          <div style={{display:"flex",gap:18,fontSize:11}}>
            <span style={{color:C.blue,display:"flex",alignItems:"center",gap:3}}><IconMegaphone size={11}/> {b.tv}</span>
            <span style={{color:C.yellow,display:"flex",alignItems:"center",gap:3}}><IconChair size={11}/> {b.ts}</span>
            <span style={{color:C.red,display:"flex",alignItems:"center",gap:3}}><IconHandshake size={11}/> {b.td}</span>
          </div>
          {expanded===b.idx&&b.members.length>0&&<div style={{marginTop:12,borderTop:`1px solid ${C.border}`,paddingTop:10}}>
            {b.members.map((m,i)=><div key={i} style={{display:"flex",alignItems:"center",gap:8,padding:"5px 0"}}>
              <MiniCharacter role={m.role} evo={getEvo(m.level)} size={1.3}/>
              <div style={{flex:1,fontSize:11,color:C.text}}>{m.name}</div>
              <span style={{fontSize:10,color:ROLES[m.role]?.color}}>{ROLES[m.role]?.name}</span>
              <span style={{fontSize:13,fontWeight:700,color:C.gold,fontFamily:FN}}>{calcScore(m.voice,m.seat,m.deal)}</span>
            </div>)}
          </div>}
        </div>
      </div>;})}
    </div>
  </div>;
}

function KPIDashScreen({kpi,player}){
  const days=["月","火","水","木","金","土","日"];
  const wd=[{v:25,s:8,d:2},{v:30,s:10,d:3},{v:22,s:7,d:1},{v:28,s:9,d:2},{v:kpi.voice,s:kpi.seat,d:kpi.deal},{v:0,s:0,d:0},{v:0,s:0,d:0}];
  const mv=Math.max(...wd.map(d=>d.v),1);
  return <div style={{paddingBottom:90}}>
    <div style={{padding:"16px 18px 6px"}}><SH icon={<IconChart size={14}/>} label="KPI Dashboard"/></div>
    <div style={{padding:"0 18px",marginBottom:16}}>
      <div style={{background:C.surface,borderRadius:14,border:`1px solid ${C.border}`,padding:18}}>
        <div style={{fontSize:11,color:C.textDim,marginBottom:14}}>今週の声がけ推移</div>
        <div style={{display:"flex",alignItems:"flex-end",gap:6,height:110}}>
          {wd.map((d,i)=>{const td=i===4;return <div key={i} style={{flex:1,display:"flex",flexDirection:"column",alignItems:"center",gap:4}}>
            <div style={{fontSize:9,color:td?C.gold:C.blue,fontWeight:700,fontFamily:FN}}>{d.v>0?d.v:""}</div>
            <div style={{width:"100%",borderRadius:"4px 4px 0 0",transition:"height 0.6s ease",height:`${Math.max(3,(d.v/mv)*80)}px`,background:td?"linear-gradient(180deg,#FFD700,#FF6B00)":d.v>0?`linear-gradient(180deg,${C.blue},${C.blue}88)`:"#1a1a1e",boxShadow:td?`0 0 10px ${C.gold}44`:"none"}}/>
            <div style={{fontSize:9,color:td?C.gold:C.textDim,fontWeight:td?700:400}}>{days[i]}{td?"*":""}</div>
          </div>;})}
        </div>
      </div>
    </div>
    <div style={{padding:"0 18px",display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:18}}>
      {[{l:"今週合計",v:wd.reduce((s,d)=>s+calcScore(d.v,d.s,d.d),0),c:C.gold,ic:<IconCrown size={14}/>},{l:"今日の戦闘力",v:calcScore(kpi.voice,kpi.seat,kpi.deal),c:C.red,ic:<IconZap size={14}/>},{l:"着座率",v:kpi.voice>0?`${Math.round((kpi.seat/kpi.voice)*100)}%`:"0%",c:C.green,ic:<IconTrendUp size={14}/>},{l:"レベル",v:`Lv.${player.level}`,c:C.purple,ic:<IconShield size={14}/>}].map((cd,i)=>
        <div key={i} style={{background:C.surface,borderRadius:14,border:`1px solid ${C.border}`,padding:16,textAlign:"center"}}>
          <div style={{display:"flex",alignItems:"center",justifyContent:"center",gap:4,marginBottom:6}}><span style={{color:cd.c+"88",display:"flex"}}>{cd.ic}</span><span style={{fontSize:10,color:C.textDim}}>{cd.l}</span></div>
          <div style={{fontSize:24,fontWeight:900,color:cd.c,fontFamily:FN}}>{cd.v}</div>
        </div>
      )}
    </div>
    <div style={{padding:"0 18px"}}>
      <SH icon={<IconZap size={14}/>} label="改善ポイント"/>
      <div style={{background:C.surface,borderRadius:14,border:`1px solid ${C.border}`,padding:16}}>
        {[{ic:<IconTrendUp size={15} color={C.green}/>,t:"着座率が高い。クローザー力を活かして成約を狙おう"},{ic:<IconZap size={15} color={C.yellow}/>,t:kpi.voice<15?"声がけペースが落ちている。午後イチで巻き返しを":"声がけ好調。このペースを維持しよう"},{ic:<IconTarget size={15} color={C.red}/>,t:kpi.deal<2?"成約あと1件で目標達成。提案の切り口を変えてみよう":"成約好調。チームを引っ張っていこう"}].map((tip,i)=>
          <div key={i} style={{display:"flex",gap:10,padding:"10px 0",alignItems:"flex-start",borderBottom:i<2?`1px solid ${C.border}`:"none"}}><span style={{flexShrink:0,marginTop:1}}>{tip.ic}</span><span style={{fontSize:12,color:C.text,lineHeight:1.6}}>{tip.t}</span></div>
        )}
      </div>
    </div>
  </div>;
}

function AvatarScreen({player}){
  const evo=getEvo(player.level), roleInfo=ROLES[player.role], stageNames={1:"見習い",2:"一人前",3:"達人"}, nextLv=evo===1?10:evo===2?18:null;
  return <div style={{paddingBottom:90}}>
    <div style={{display:"flex",flexDirection:"column",alignItems:"center",padding:"32px 18px 20px",background:"linear-gradient(180deg,#0a0508 0%,#140608 40%,#0C0C0E 100%)",position:"relative",overflow:"hidden"}}>
      <div style={{position:"absolute",inset:0,opacity:0.03,pointerEvents:"none",backgroundImage:`linear-gradient(${C.red} 1px,transparent 1px),linear-gradient(90deg,${C.red} 1px,transparent 1px)`,backgroundSize:"30px 30px"}}/>
      <div style={{fontSize:10,color:roleInfo.color,letterSpacing:5,fontWeight:700,marginBottom:20,textTransform:"uppercase"}}>{roleInfo.name} ── {roleInfo.title}</div>
      <Character role={player.role} evo={evo} size={8} glow={true} animate={true}/>
      <div style={{marginTop:16,fontSize:22,fontWeight:900,color:C.gold,fontFamily:FN}}>Lv.{player.level}</div>
      <div style={{fontSize:14,color:C.text,marginTop:6,padding:"5px 20px",background:`${C.gold}0d`,border:`1px solid ${C.gold}22`,borderRadius:20}}>{getTitle(player.level)}</div>
    </div>
    <div style={{padding:"20px 18px"}}>
      <SH icon={<IconArrowUp size={14}/>} label="進化ステージ"/>
      <div style={{display:"flex",gap:8}}>
        {[1,2,3].map(s=>{const active=s===evo,unlocked=s<=evo;return <div key={s} style={{flex:1,padding:"14px 8px",textAlign:"center",borderRadius:14,background:active?"#1a0e10":C.surface,border:`1px solid ${active?C.red+"44":unlocked?C.green+"33":C.border}`}}>
          <div style={{display:"flex",justifyContent:"center",marginBottom:8}}><Character role={player.role} evo={s} size={2.5} glow={false} animate={active}/></div>
          <div style={{fontSize:10,fontWeight:700,color:active?C.red:unlocked?C.green:C.textDim}}>Stage {s}</div>
          <div style={{fontSize:9,color:C.textMid,marginTop:2}}>{stageNames[s]}</div>
          {unlocked&&<div style={{fontSize:9,color:C.green,marginTop:3,display:"flex",alignItems:"center",justifyContent:"center",gap:2}}><IconCheck size={9}/> 解放済</div>}
        </div>;})}
      </div>
      {nextLv&&<div style={{marginTop:12,padding:16,background:C.surface,borderRadius:14,border:`1px solid ${C.border}`}}>
        <div style={{fontSize:11,color:C.textDim,marginBottom:6}}>次の進化条件</div>
        <div style={{fontSize:14,fontWeight:700,color:C.gold}}>Lv.{nextLv} に到達</div>
        <div style={{marginTop:8}}><XPBar current={player.level} max={nextLv} color={C.red}/><div style={{fontSize:10,color:C.textDim,marginTop:3}}>Lv.{player.level} / Lv.{nextLv}</div></div>
      </div>}
      <div style={{marginTop:20}}>
        <SH icon={<IconShield size={14}/>} label="ステータス"/>
        <div style={{background:C.surface,borderRadius:14,border:`1px solid ${C.border}`,padding:16}}>
          {[{label:"声がけ力",value:72,color:C.blue},{label:"交渉力",value:85,color:C.yellow},{label:"成約力",value:60,color:C.red},{label:"統率力",value:45,color:C.purple}].map((st,i)=>
            <div key={i} style={{marginBottom:i<3?12:0}}><div style={{display:"flex",justifyContent:"space-between",marginBottom:4}}><span style={{fontSize:11,color:C.textMid}}>{st.label}</span><span style={{fontSize:11,color:st.color,fontWeight:700,fontFamily:FN}}>{st.value}</span></div><XPBar current={st.value} max={100} color={st.color} height={5}/></div>
          )}
        </div>
      </div>
    </div>
  </div>;
}

// ═══════════════════════════════════════════════
//  APP SHELL
// ═══════════════════════════════════════════════

const TABS=[{id:"home",icon:IconSword,label:"アリーナ"},{id:"branch",icon:IconMap,label:"拠点"},{id:"kpi",icon:IconChart,label:"KPI"},{id:"avatar",icon:IconUser,label:"アバター"}];

export default function App(){
  const[tab,setTab]=useState("home");
  const[kpi,setKpi]=useState({voice:23,seat:7,deal:2});
  const[player]=useState({name:"あなた",role:"closer",level:12,xp:68});

  const screen=(()=>{switch(tab){
    case"home":return<HomeScreen player={player} kpi={kpi} setKpi={setKpi} team={TEAM_DATA}/>;
    case"branch":return<BranchScreen team={TEAM_DATA}/>;
    case"kpi":return<KPIDashScreen kpi={kpi} player={player}/>;
    case"avatar":return<AvatarScreen player={player}/>;
    default:return null;
  }})();

  return <div style={{maxWidth:430,margin:"0 auto",background:C.bg,height:"100vh",display:"flex",flexDirection:"column",overflow:"hidden",fontFamily:"'Noto Sans JP','Helvetica Neue',sans-serif",color:C.text}}>
    <style>{`@keyframes floatUp{0%{opacity:1;transform:translateX(-50%) translateY(0);}100%{opacity:0;transform:translateX(-50%) translateY(-28px);}}*{box-sizing:border-box;margin:0;padding:0;}::-webkit-scrollbar{width:3px;}::-webkit-scrollbar-thumb{background:#333;border-radius:2px;}::-webkit-scrollbar-track{background:transparent;}`}</style>
    <link href="https://fonts.googleapis.com/css2?family=Orbitron:wght@400;700;900&family=Noto+Sans+JP:wght@400;600;700;900&display=swap" rel="stylesheet"/>
    <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"11px 18px",background:"#08080a",borderBottom:"1px solid #181820",flexShrink:0}}>
      <div style={{display:"flex",alignItems:"center",gap:7}}><IconSword size={16} color={C.red}/><span style={{fontSize:15,fontWeight:900,letterSpacing:3,fontFamily:FN,background:C.gradientFire,WebkitBackgroundClip:"text",WebkitTextFillColor:"transparent"}}>SALES ARENA</span></div>
      <span style={{fontSize:9,color:C.textDim,letterSpacing:1}}>PROTOTYPE v0.2</span>
    </div>
    <div style={{flex:1,overflowY:"auto",overflowX:"hidden",WebkitOverflowScrolling:"touch"}}>{screen}</div>
    <div style={{display:"flex",background:"#08080a",borderTop:"1px solid #181820",padding:"7px 0 max(env(safe-area-inset-bottom, 6px), 6px)",flexShrink:0}}>
      {TABS.map(t=>{const active=tab===t.id,Icon=t.icon;return <div key={t.id} onClick={()=>setTab(t.id)} style={{flex:1,textAlign:"center",padding:"5px 0",cursor:"pointer"}}>
        <div style={{display:"flex",justifyContent:"center",marginBottom:3}}><Icon size={19} color={active?C.red:C.textDim}/></div>
        <div style={{fontSize:9,fontWeight:active?700:400,color:active?C.red:C.textDim}}>{t.label}</div>
        {active&&<div style={{width:14,height:2,background:C.red,borderRadius:1,margin:"3px auto 0",boxShadow:`0 0 6px ${C.red}88`}}/>}
      </div>;})}
    </div>
  </div>;
}
