import React, { useCallback, useEffect, useRef, useState } from "react";
import { FRUIT_MATCH as RULES, FRUIT_MATCH_FRUITS as FRUITS, MATCH_THEMES, MATCH_COLORS, MATCH_CATS, matchThemeAt, matchRankingPeriod, formatFruitTime } from "./fruitMatchRules.js";
import "./fruitMatchGame.css";
import {useMiniGameSound,MiniGameSoundButton} from "./useMiniGameSound";

type FruitRecord = {username:string;displayName:string;elapsedMs:number;moves:number;achievedAt:string};
type GameResult = {roundId:string;won:boolean;pairs:number;moves:number;elapsedMs:number;earned:number;reason:string;createdAt:string};
type Stats = {played:number;wins:number;completed:number;best:FruitRecord|null;history:GameResult[];dailyRewardCount:number;dailyPlayCount:number;playDay:string;totalSparks:number;rewardDay:string;recoveryAvailable?:boolean};
type FruitWeek={kind?:"weekly"|"monthly";activeTheme?:string;weekKey:string;startAt:string|null;nextResetAt:string;previousPending:boolean;
  championSparks:number;previousChampion:(FruitRecord&{amount:number;weekKey:string;awardedAt:string})|null};
type GameData = {stats:Stats;leaderboard:FruitRecord[];week?:FruitWeek};
type Round = {token:string;deck:number[];theme:string;numbers:number[];began:number;trace:{card:number;at:number}[];first:number|null;
  open:Set<number>;matched:Set<number>;lockedUntil:number;moves:number;phase:"playing"|"saving"|"complete"|"error";localResult?:GameResult};
const EMPTY:Stats={played:0,wins:0,completed:0,best:null,history:[],dailyRewardCount:0,dailyPlayCount:0,playDay:"",totalSparks:0,rewardDay:""};
const PREVIEW=Array.from({length:RULES.pairs*2},(_,index)=>index%RULES.pairs);

export default function FruitMatchGame({username,sessionId}:{username:string;sessionId:string}) {
  const sound=useMiniGameSound();
  const [tab,setTab]=useState<"play"|"rank"|"stats">("play");
  const [data,setData]=useState<GameData>({stats:EMPTY,leaderboard:[]});
  const [loading,setLoading]=useState(false),[starting,setStarting]=useState(false),[imagesReady,setImagesReady]=useState(false);
  const [error,setError]=useState("");
  const [now,setNow]=useState(()=>Date.now());
  const [todayTheme,setTodayTheme]=useState(()=>matchThemeAt());
  const [viewTheme,setViewTheme]=useState<keyof typeof MATCH_THEMES>(()=>matchThemeAt());
  useEffect(()=>{if(tab!=="rank")return;const clock=window.setInterval(()=>setNow(Date.now()),1000);
    return()=>window.clearInterval(clock);},[tab]);
  useEffect(()=>{const timer=window.setInterval(()=>setTodayTheme(matchThemeAt()),30000);return()=>window.clearInterval(timer);},[]);
  const [result,setResult]=useState<GameResult|null>(null);
  const [snapshot,setSnapshot]=useState({deck:PREVIEW,open:new Set(PREVIEW.map((_,index)=>index)),matched:new Set<number>(),remaining:RULES.durationMs,moves:0,phase:"ready"});
  const round=useRef<Round|null>(null),mounted=useRef(false),busy=useRef(false),requestId=useRef("");
  const hideDelay=useRef<number>();
  const dataRequest=useRef(0);
  const theme=round.current?.phase==="playing"||round.current?.phase==="saving"||round.current?.phase==="error"?round.current.theme:todayTheme;
  const themeInfo=MATCH_THEMES[theme as keyof typeof MATCH_THEMES]||MATCH_THEMES.fruit;
  const monthly=matchRankingPeriod().kind==="monthly";
  useEffect(()=>{if(monthly&&tab==="rank")setViewTheme(todayTheme);},[monthly,tab,todayTheme]);
  const numbers=round.current?.numbers?.length?round.current.numbers:[49,80,32,64,17,90,25,91,58,43,76,12];

  const request=useCallback(async(action:string,extra:object={})=>{
    const response=await fetch("/api/sparks-admin",{method:"POST",headers:{"content-type":"application/json"},cache:"no-store",
      body:JSON.stringify({action,actorUsername:username,sessionId,...extra})});
    const body=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(String(body.error||"ไม่สามารถเชื่อมต่อเกมได้ กรุณาลองอีกครั้ง"));
    return body;
  },[username,sessionId]);
  const refreshData=useCallback(async()=>{
    if(!username||!sessionId)return;
    const requestNo=++dataRequest.current;
    setLoading(true);setError("");
    setData(previous=>({...previous,leaderboard:[],stats:EMPTY,week:undefined}));
    try{const next=await request("fruit-match-data",{theme:viewTheme});
      if(mounted.current&&requestNo===dataRequest.current)setData(next);}
    catch(reason){if(mounted.current&&requestNo===dataRequest.current)setError(reason instanceof Error?reason.message:"โหลดสถิติไม่สำเร็จ");}
    finally{if(mounted.current&&requestNo===dataRequest.current)setLoading(false);}
  },[username,sessionId,request,viewTheme]);
  const show=useCallback(()=>{
    const current=round.current;if(!current)return;
    setSnapshot({deck:current.deck,open:new Set(current.open),matched:new Set(current.matched),
      remaining:Math.max(0,RULES.durationMs-(performance.now()-current.began)),moves:current.moves,phase:current.phase});
  },[]);
  const submit=useCallback(async(current:Round)=>{
    if(busy.current||round.current!==current||!["playing","error"].includes(current.phase))return;
    busy.current=true;current.phase="saving";show();setError("");
    const won=current.matched.size===RULES.pairs*2;
    if(!current.localResult&&!won)sound.play("timeout");
    const elapsedMs=won?Math.round((current.trace.at(-1)?.at||0)/10)*10:RULES.durationMs;
    current.localResult={roundId:"",won,pairs:current.matched.size/2,moves:current.moves,elapsedMs,earned:0,reason:"pending",createdAt:""};
    setResult(current.localResult);
    try{
      const saved=await request("fruit-match-finish",{token:current.token,trace:current.trace});
      if(!mounted.current||round.current!==current)return;
      current.phase="complete";dataRequest.current++;setLoading(false);setResult(saved.result);setViewTheme(current.theme as "fruit"|"number"|"color"|"cat");setData({stats:saved.stats,leaderboard:saved.leaderboard,week:saved.week});
      if(saved.result.won)sound.play("win");
      if(saved.result.earned>0)window.dispatchEvent(new Event("qa:sparks-updated"));
    }catch(reason){
      if(!mounted.current||round.current!==current)return;
      current.phase="error";setError(reason instanceof Error?reason.message:"บันทึกผลไม่สำเร็จ กรุณาลองอีกครั้ง");
    }finally{busy.current=false;if(mounted.current)show();}
  },[request,show,sound.play]);
  const tick=useCallback(()=>{
    const current=round.current;if(!current||current.phase!=="playing")return;
    if(performance.now()-current.began>=RULES.durationMs)void submit(current);
    else show();
  },[show,submit]);
  useEffect(()=>{
    mounted.current=true;void refreshData();
    const interval=window.setInterval(tick,100);
    document.addEventListener("visibilitychange",tick);
    return()=>{mounted.current=false;window.clearInterval(interval);window.clearTimeout(hideDelay.current);document.removeEventListener("visibilitychange",tick);};
  },[refreshData,tick]);
  useEffect(()=>{
    let active=true,count=0;
    const images=FRUITS.map(fruit=>{
      const image=new Image();
      image.onload=()=>{count++;if(active&&count===FRUITS.length)setImagesReady(true);};
      image.onerror=()=>{if(active)setError("โหลดภาพผลไม้ไม่สำเร็จ กรุณารีเฟรชหน้าแล้วลองใหม่");};
      image.src=fruit.image;return image;
    });
    return()=>{active=false;for(const image of images){image.onload=null;image.onerror=null;}};
  },[]);
  const [recovering,setRecovering]=useState(false);
  const recover=async()=>{
    if(recovering||busy.current)return;
    setRecovering(true);setError("");
    try{
      const recovered=await request("fruit-match-recover");
      if(recovered.refunded)window.dispatchEvent(new Event("qa:sparks-updated"));
      round.current=null;setResult(null);requestId.current="";
      setSnapshot({deck:PREVIEW,open:new Set(PREVIEW.map((_,index)=>index)),matched:new Set<number>(),remaining:RULES.durationMs,moves:0,phase:"ready"});
      await refreshData();
    }catch(reason){setError(reason instanceof Error?reason.message:"คืนค่าเล่นไม่สำเร็จ");}
    finally{setRecovering(false);}
  };
  const start=async()=>{
    if(busy.current||!imagesReady||round.current?.phase==="playing"||round.current?.phase==="saving")return;
    sound.unlock();
    busy.current=true;setStarting(true);setError("");
    try{
      if(!requestId.current)requestId.current=typeof crypto!=="undefined"&&typeof crypto.randomUUID==="function"
        ?crypto.randomUUID():"fruit-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2);
      const started=await request("fruit-match-start",{requestId:requestId.current});
      if(!mounted.current)return;
      if(!Array.isArray(started.deck)||started.deck.length!==RULES.pairs*2||started.deck.some((n:number)=>!Number.isInteger(n)||!FRUITS[n]))throw new Error("ไม่สามารถโหลดกระดานเกมได้");
      window.clearTimeout(hideDelay.current);requestId.current="";setResult(null);setViewTheme(started.theme||todayTheme);
      setData(previous=>({...previous,stats:started.stats}));
      window.dispatchEvent(new Event("qa:sparks-updated"));
      round.current={token:started.token,deck:started.deck,theme:started.theme||todayTheme,numbers:started.numbers||[],began:performance.now(),trace:[],first:null,
        open:new Set(),matched:new Set(),lockedUntil:0,moves:0,phase:"playing"};show();sound.play("start");
    }catch(reason){if(mounted.current)setError(reason instanceof Error?reason.message:"เริ่มเกมไม่สำเร็จ");}
    finally{busy.current=false;if(mounted.current)setStarting(false);}
  };
  const flip=(index:number)=>{
    const current=round.current;if(!current||current.phase!=="playing")return;
    const at=Math.floor(performance.now()-current.began),last=current.trace.at(-1);
    if(at>=RULES.durationMs){void submit(current);return;}
    if(at<current.lockedUntil||current.open.has(index)||current.matched.has(index)||(last&&at-last.at<RULES.minimumFlipMs))return;
    sound.play("flip");
    current.trace.push({card:index,at});current.open.add(index);
    if(current.first===null){current.first=index;show();return;}
    const previous=current.first;current.first=null;current.moves++;
    if(current.deck[previous]===current.deck[index]){
      current.matched.add(previous);current.matched.add(index);show();
      if(current.matched.size===RULES.pairs*2)void submit(current);
      else sound.play("match");
    }else{
      current.lockedUntil=at+RULES.mismatchMs;show();sound.play("mismatch");
      hideDelay.current=window.setTimeout(()=>{
        if(round.current!==current||current.phase!=="playing")return;
        current.open.delete(previous);current.open.delete(index);show();
      },RULES.mismatchMs);
    }
  };
  const playing=snapshot.phase==="playing",saving=snapshot.phase==="saving",failed=snapshot.phase==="error";
  const myRank=data.leaderboard.findIndex(row=>row.username.toLowerCase()===username.toLowerCase());
  const complete=snapshot.phase==="complete";
  const remaining=Math.max(0,Date.parse(data.week?.nextResetAt||"")-now)||0;
  const countdown=data.week?[
    String(Math.floor(remaining/3600000)).padStart(2,"0"),
    String(Math.floor(remaining/60000)%60).padStart(2,"0"),
    String(Math.floor(remaining/1000)%60).padStart(2,"0"),
  ].join(":"):"--:--:--";
  return <section className="qfm-root" aria-label={themeInfo.title+" มินิเกมจับคู่"}>
    <header className="qfm-brand"><span>✦ QA SPARKS · MINI GAMES</span><span>12 คู่ / 24 ใบ</span><MiniGameSoundButton enabled={sound.enabled} onToggle={sound.toggle}/></header>
    <div className="qfm-heading"><div><p>{monthly?"เกมประจำเดือน":themeInfo.days} · {themeInfo.label} แล้วทำเวลาให้ดีที่สุด</p><h2>{themeInfo.title}</h2><small>12 คู่ · 24 ใบ · 2 นาที 30 วินาที · ค่าเข้า 1 Spark</small></div><div className="qfm-reward">✦ +{RULES.reward}<small>Sparks / รอบที่ผ่าน</small></div></div>
    <div className={"qfm-hero qfm-hero--"+theme} aria-label={themeInfo.label}>
      {theme==="fruit"?["strawberry","orange","watermelon","lychee","banana","apple"].map(id=>
        <img key={id} src={"/games/fruit-match/cute/"+id+".svg"} alt="" draggable={false}/>):
        theme==="number"?<strong>49 · 80 · 32</strong>:
        theme==="color"?MATCH_COLORS.slice(0,6).map(color=><span key={color} className="qfm-color-swatch" style={{backgroundColor:color}}/>):
        MATCH_CATS.slice(0,4).map((cat,i)=><img key={i} src={cat.image} alt={cat.name} loading="lazy"/>)}
      <span className="qfm-spark" aria-hidden="true">✦</span>
    </div>
    <nav className="qfm-tabs" role="tablist" aria-label={monthly?"Monthly Matching":"Weekly Matching"}>
      {([["play","เล่นเกม"],["rank","อันดับผู้เล่น"],["stats","สถิติของฉัน"]] as const).map(([key,label])=><button key={key} id={"qfm-tab-"+key} type="button" role="tab" aria-selected={tab===key} aria-controls={"qfm-"+key} onClick={()=>setTab(key)}>{label}</button>)}
    </nav>
    <section id="qfm-play" role="tabpanel" aria-labelledby="qfm-tab-play" hidden={tab!=="play"}>
      <div className="qfm-metrics"><div><span>เวลาที่เหลือ</span><strong>{formatFruitTime(snapshot.remaining)}</strong></div><div><span>จับคู่แล้ว</span><strong>{snapshot.matched.size/2} <small>/ 12</small></strong></div><div><span>เปิดจับคู่</span><strong>{snapshot.moves} <small>ครั้ง</small></strong></div></div>
      <div className="qfm-timer" aria-hidden="true"><span style={{width:(snapshot.remaining/RULES.durationMs*100)+"%"}}/></div>
      <div className="qfm-board-wrap"><div className="qfm-board" aria-label={"การ์ด "+themeInfo.label+" 24 ใบ"}>
        {snapshot.deck.map((fruit,index)=>{
          const open=snapshot.open.has(index),matched=snapshot.matched.has(index);
          const itemName=theme==="fruit"?FRUITS[fruit].name:theme==="number"?String(numbers[fruit]):theme==="color"?"สีที่ "+(fruit+1):MATCH_CATS[fruit].name;
          return <button key={index} type="button" className={"qfm-tile"+(open?" is-open":"")+(matched?" is-matched":"")} disabled={!playing||matched}
            aria-label={matched?itemName+" จับคู่แล้ว":open?itemName:"การ์ดใบที่ "+(index+1)} onClick={()=>flip(index)} data-fruit-card={index}>
            <span className="qfm-flipper"><span className="qfm-back" aria-hidden="true">✦</span><span className={"qfm-face qfm-face--"+theme} style={theme==="color"?{backgroundColor:MATCH_COLORS[fruit]}:undefined} aria-hidden="true">
              {theme==="fruit"?<img src={FRUITS[fruit].image} width="100" height="100" alt="" draggable={false}/>:
                theme==="number"?<strong className="qfm-number">{numbers[fruit]}</strong>:
                theme==="cat"?<img className="qfm-cat-photo" src={MATCH_CATS[fruit].image} alt="" loading="lazy" draggable={false}/>:null}
            </span></span>
          </button>;
        })}
      </div>{result?<div className="qfm-result" role="status" aria-live="polite"><span aria-hidden="true">{saving?"…":failed?"↻":result.won?"🏆":"⏰"}</span><h3>{saving?"กำลังบันทึกผล…":failed?"บันทึกผลไม่สำเร็จ":result.won?"จับคู่ครบ 12 คู่แล้ว!":"หมดเวลาแล้ว"}</h3><strong>{formatFruitTime(result.elapsedMs,true)}</strong><p>จับคู่ได้ {result.pairs} / 12 คู่ · เปิด {result.moves} ครั้ง</p>
        {complete?<><p className="qfm-result-points">{result.earned?`+${result.earned} Sparks`:result.reason==="daily-limit"?"รับ Sparks ครบ 2 ครั้งวันนี้แล้ว":"รอบนี้ยังไม่ได้รับ Sparks"}</p>{result.won?<button type="button" className="qfm-secondary" onClick={()=>setTab("rank")}>ดูอันดับของฉัน →</button>:null}</>:null}
      </div>:null}</div>
      <div className="qfm-message" aria-live="polite">{playing?"เปิดทีละ 2 ใบ แล้วจับคู่ให้เหมือนกัน":saving?"กรุณารอการบันทึกผล":complete?"บันทึกผลการเล่นแล้ว":failed?"ลองบันทึกอีกครั้งก่อนเริ่มรอบใหม่":"พร้อมแล้วกดเริ่ม ภาพจะสลับตำแหน่งใหม่ทุกรอบ"}</div>
      {failed?<button type="button" className="qfm-primary" onClick={()=>round.current&&void submit(round.current)}>ลองบันทึกผลอีกครั้ง</button>:null}
      <button className="qfm-primary" type="button" onClick={()=>void start()} disabled={playing||saving||starting||!imagesReady||!username||!sessionId||data.stats.dailyPlayCount>=RULES.dailyPlayLimit}>
        {starting?"กำลังเริ่มเกม…":playing?"กำลังเล่น…":saving?"กำลังบันทึก…":!imagesReady?"กำลังโหลดภาพ…":data.stats.dailyPlayCount>=RULES.dailyPlayLimit?"ครบ 2 ครั้งวันนี้แล้ว":snapshot.phase==="ready"?"เริ่มเล่น · ใช้ 1 Spark →":"เล่นอีกครั้ง · ใช้ 1 Spark →"}</button>
      {data.stats.recoveryAvailable?<div className="qfm-recovery">
        <p>พบรอบเกมค้างระหว่างปรับปรุงระบบที่หัก 1 Spark แต่ยังไม่มีผลการเล่น</p>
        <button type="button" disabled={recovering} onClick={()=>void recover()}>
          {recovering?"กำลังตรวจสอบและคืนคะแนน…":"คืน 1 Spark และคืนสิทธิ์เล่นรอบที่ค้าง"}
        </button>
      </div>:null}
      <div className="qfm-footbar"><span>เล่นวันนี้ <b>{data.stats.dailyPlayCount} / {RULES.dailyPlayLimit}</b> ครั้ง</span><span>ได้รับจากเกม <b>{data.stats.totalSparks}</b> Sparks</span></div>
    </section>
    <section id="qfm-rank" role="tabpanel" aria-labelledby="qfm-tab-rank" hidden={tab!=="rank"}>
      <div className="qfm-theme-tabs" role="group" aria-label="เลือกเกมสำหรับอันดับและสถิติ">
        {(monthly?[todayTheme]:(Object.keys(MATCH_THEMES) as Array<keyof typeof MATCH_THEMES>)).map(key=>
          <button key={key} type="button" aria-pressed={viewTheme===key} className={viewTheme===key?"is-active":""} onClick={()=>setViewTheme(key)}>
            {MATCH_THEMES[key].title}
          </button>)}
      </div>
      <div className="qfm-section-head"><h3>ใครจับคู่ครบเร็วที่สุด?</h3><button type="button" className="qfm-text-button" disabled={loading} onClick={()=>void refreshData()}>{loading?"กำลังโหลด…":"อัปเดตอันดับ"}</button></div>
      <p className="qfm-caption">อันดับเฉพาะ {MATCH_THEMES[viewTheme].title} · ใช้เวลาที่ดีที่สุดต่อคน เฉพาะรอบที่จับคู่ครบ 12 คู่</p>
      <div className="qfm-weekly-panel" aria-label={monthly?"รางวัลแชมป์ประจำเดือน":"รางวัลแชมป์ประจำสัปดาห์"}>
        <div><strong>🏆 {monthly?"Monthly Champion":"Weekly Champion"}</strong><small>อันดับ 1 เมื่อปิดรอบ รับเพิ่ม 100 Sparks</small></div>
        <div><strong>{countdown}</strong><small>{data.week?.weekKey==="legacy"?"เริ่มรอบแรก 23 พ.ย. 11:00 น.":monthly?"รีเซ็ตวันที่ 1 ของเดือนถัดไป 11:00 น.":"รีเซ็ตทุกจันทร์ 11:00 น."}</small></div>
      </div>
      {data.week?.previousChampion?<p className="qfm-champion-last">🏅 {monthly?"แชมป์รอบก่อน":"แชมป์สัปดาห์ก่อน"}: <b>{data.week.previousChampion.displayName||data.week.previousChampion.username}</b> · +100 Sparks</p>:
        data.week?.previousPending?<p className="qfm-champion-last">กำลังสรุปรางวัลแชมป์รอบที่ผ่านมา</p>:null}
      <p className="qfm-week-label">{data.week?.weekKey==="legacy"?"อันดับเดิมก่อนเริ่มรอบรายสัปดาห์":monthly?"อันดับประจำเดือนนี้":"อันดับประจำสัปดาห์นี้"}</p>
      <table className="qfm-table"><thead><tr><th>อันดับ / ผู้เล่น</th><th>เวลา</th><th>เปิดจับคู่</th></tr></thead><tbody>{data.leaderboard.map((row,index)=><tr key={row.username} className={row.username.toLowerCase()===username.toLowerCase()?"is-you":""}><td><span className="qfm-rank-num">{index<3?["🥇","🥈","🥉"][index]:index+1}</span>{viewTheme==="fruit"?<img className="qfm-player-fruit" src={FRUITS[index%FRUITS.length].image} alt="" draggable={false}/>:
          viewTheme==="cat"?<img className="qfm-player-fruit qfm-rank-cat" src={MATCH_CATS[index%MATCH_CATS.length].image} alt="" loading="lazy"/>:
          viewTheme==="number"?<span className="qfm-rank-icon qfm-rank-number">49</span>:
          <span className="qfm-rank-icon" style={{background:MATCH_COLORS[index%MATCH_COLORS.length]}}/>}{row.displayName||row.username}</td><td>{formatFruitTime(row.elapsedMs,true)}</td><td>{row.moves} ครั้ง</td></tr>)}</tbody></table>
      {!data.leaderboard.length?<p className="qfm-empty">ยังไม่มีผู้เล่นทำสำเร็จ มาเป็นคนแรกกัน</p>:null}
      <p className="qfm-my-rank">{myRank>=0?`คุณอยู่อันดับ ${myRank+1} · เวลาดีที่สุด ${formatFruitTime(data.leaderboard[myRank].elapsedMs,true)}`:data.stats.best?"สถิติของคุณอยู่นอก 100 อันดับแรก":"เล่นผ่านรอบแรกเพื่อเพิ่มชื่อในอันดับ"}</p>
      <p className="qfm-caption">เวลาเท่ากัน ดูจำนวนครั้งที่เปิดจับคู่ หากยังเท่ากันให้ผู้ที่ทำได้ก่อนอยู่สูงกว่า</p>
    </section>
    <section id="qfm-stats" role="tabpanel" aria-labelledby="qfm-tab-stats" hidden={tab!=="stats"}>
<div className="qfm-theme-tabs" role="group" aria-label="เลือกเกมสำหรับอันดับและสถิติ">
        {(Object.keys(MATCH_THEMES) as Array<keyof typeof MATCH_THEMES>).map(key=>
          <button key={key} type="button" aria-pressed={viewTheme===key} className={viewTheme===key?"is-active":""} onClick={()=>setViewTheme(key)}>
            {MATCH_THEMES[key].title}
          </button>)}
      </div>
      <h3>สถิติของฉัน · {MATCH_THEMES[viewTheme].title}</h3><div className="qfm-personal"><div><span>เล่นทั้งหมด</span><strong>{data.stats.played} <small>รอบ</small></strong></div><div><span>ผ่านแล้ว</span><strong>{data.stats.wins} <small>รอบ</small></strong></div><div><span>เวลาดีที่สุด</span><strong>{data.stats.best?formatFruitTime(data.stats.best.elapsedMs,true):"—"}</strong></div></div>
      <h4>ผลการเล่นล่าสุด</h4>{data.stats.history.length?<table className="qfm-table"><thead><tr><th>ผล / วันที่เล่น</th><th>เวลาที่ใช้</th><th>คู่ที่ได้</th></tr></thead><tbody>{[...data.stats.history].reverse().map(row=><tr key={row.roundId}><td>{row.won?"ผ่าน":"หมดเวลา"}<small>{new Date(row.createdAt).toLocaleString("th-TH",{timeZone:"Asia/Bangkok",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false})}</small></td><td>{formatFruitTime(row.elapsedMs,true)}</td><td>{row.pairs} / 12</td></tr>)}</tbody></table>:<p className="qfm-empty">ยังไม่มีผลการเล่น ลองเล่นรอบแรกกัน</p>}
    </section>
    {error?<div className="qfm-error" role="alert">{error}</div>:null}
    <p className="qfm-note">ค่าเข้า {RULES.entryFee} Spark (ไม่คืนเมื่อแพ้/ออกกลางเกม) · ชนะรับ {RULES.reward} Sparks · เล่นได้ {RULES.dailyPlayLimit} ครั้ง/วัน · เวลาไทย · สลับแท็บแล้วยังจับเวลาต่อ</p>
    <div className={"qfm-footer-fruits qfm-footer--"+theme} aria-hidden="true">
      {theme==="fruit"?["strawberry","orange","watermelon","mangosteen","banana","apple"].map(id=>
        <img key={id} src={"/games/fruit-match/cute/"+id+".svg"} alt=""/>):
      theme==="number"?[49,80,32,64,17,90].map((n,i)=><span key={i} className="qfm-footer-number">{n}</span>):
      theme==="color"?MATCH_COLORS.slice(0,6).map((color,i)=><span key={i} className="qfm-footer-color" style={{backgroundColor:color}}/>):
      MATCH_CATS.slice(0,6).map((cat,i)=><img className="qfm-footer-cat" key={i} src={cat.image} alt=""/>)}
    </div>
  </section>;
}
