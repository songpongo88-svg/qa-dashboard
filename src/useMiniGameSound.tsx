import React,{useCallback,useEffect,useRef,useState} from "react";
import {createGameSound,GAME_SOUND_KEY,type GameCue} from "./miniGameAudio.js";
import "./miniGameSound.css";
function storedSetting(){try{return window.localStorage.getItem(GAME_SOUND_KEY)!=="off";}catch{return true;}}
export function useMiniGameSound(){
  const [enabled,setEnabled]=useState(storedSetting);
  const engine=useRef<ReturnType<typeof createGameSound>|null>(null);
  const enabledRef=useRef(enabled),active=useRef(true);
  const getEngine=useCallback(()=>{
    if(!engine.current){
      engine.current=createGameSound(()=>{
        if(typeof window==="undefined")return null;
        const Audio=window.AudioContext||(window as Window&{webkitAudioContext?:typeof AudioContext}).webkitAudioContext;
        return Audio?new Audio():null;
      });
      engine.current.setEnabled(enabledRef.current);
    }
    return engine.current;
  },[]);
  const unlock=useCallback(()=>{if(active.current&&enabledRef.current)getEngine().unlock();},[getEngine]);
  const play=useCallback((cue:GameCue)=>{if(active.current&&enabledRef.current&&!document.hidden)getEngine().play(cue);},[getEngine]);
  const toggle=useCallback(()=>{
    const next=!enabledRef.current;
    enabledRef.current=next;
    try{window.localStorage.setItem(GAME_SOUND_KEY,next?"on":"off");}catch{}
    getEngine().setEnabled(next);setEnabled(next);
    if(next){getEngine().unlock();getEngine().play("flip");}
  },[getEngine]);
  useEffect(()=>{active.current=true;return()=>{active.current=false;engine.current?.dispose();engine.current=null;};},[]);
  return {enabled,unlock,play,toggle};
}
export function MiniGameSoundButton({enabled,onToggle}:{enabled:boolean;onToggle:()=>void}){
 return <button className="qa-mini-sound-toggle" type="button" aria-label={enabled?"ปิดเสียงเกม":"เปิดเสียงเกม"} aria-pressed={enabled} onClick={onToggle}>
   <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M11 5 6 9H3v6h3l5 4z"/>
    {enabled?<><path d="M15 9a4 4 0 0 1 0 6"/><path d="M18 6a8 8 0 0 1 0 12"/></>:<path d="m15 10 6 6m0-6-6 6"/>}
   </svg><span>{enabled?"เสียง: เปิด":"เสียง: ปิด"}</span>
 </button>;
}
