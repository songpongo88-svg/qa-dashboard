import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createGameSound,GAME_CUES} from "../src/miniGameAudio.js";
function mock(){
 const events=[];
 const param={value:0,setValueAtTime(v,t){events.push(["set",v,t])},exponentialRampToValueAtTime(v,t){events.push(["ramp",v,t])}};
 const node=()=>({connect(){},disconnect(){},start(t){events.push(["start",t])},stop(t){events.push(["stop",t])},frequency:{...param},gain:{...param},Q:{value:0}});
 const ctx={state:"running",sampleRate:44100,currentTime:1,destination:{},createGain:node,createOscillator:node,createBiquadFilter:node,createBufferSource:node,createBuffer:(_,n)=>({getChannelData:()=>new Float32Array(n)}),resume(){this.state="running";return Promise.resolve()},close(){this.state="closed";return Promise.resolve()}};
 return {ctx,events};
}
let created=0,active;
const sound=createGameSound(()=>{created++;active=mock();return active.ctx;});
assert.equal(created,0,"no autoplay or context during construction");
for(const cue of GAME_CUES){sound.play(cue);assert(active.events.some(e=>e[0]==="start"),cue+" produces audio");active.events.length=0;}
sound.setEnabled(false);assert.equal(active.ctx.state,"closed");sound.play("flip");assert.equal(created,1);
sound.setEnabled(true);sound.play("slide");assert.equal(created,2);assert(active.events.some(e=>e[0]==="start"));sound.dispose();assert.equal(active.ctx.state,"closed");
const unavailable=createGameSound(()=>null);for(const cue of GAME_CUES)assert.doesNotThrow(()=>unavailable.play(cue));
const suspended=mock();suspended.ctx.state="suspended";let release;
suspended.ctx.resume=()=>new Promise(resolve=>{release=()=>{suspended.ctx.state="running";resolve();}});
const late=createGameSound(()=>suspended.ctx);late.play("match");late.setEnabled(false);release();await Promise.resolve();assert(!suspended.events.some(e=>e[0]==="start"),"muting cancels pending cues");
const match=readFileSync(new URL("../src/FruitMatchGame.tsx",import.meta.url),"utf8");
const puzzle=readFileSync(new URL("../src/FifteenPuzzleGame.tsx",import.meta.url),"utf8");
for(const cue of ["start","flip","match","mismatch","win","timeout"])assert(match.includes('sound.play("'+cue+'")'),cue);
for(const cue of ["start","slide","win"])assert(puzzle.includes('sound.play("'+cue+'")'),cue);
assert(match.indexOf('sound.play("flip")')>match.indexOf("current.open.has(index)"),"blocked flip must be silent");
assert(puzzle.indexOf('sound.play("slide")')>puzzle.indexOf("!allowed.includes(i)"),"blocked slide must be silent");
assert(match.includes("MiniGameSoundButton")&&puzzle.includes("MiniGameSoundButton"));
const hook=readFileSync(new URL("../src/useMiniGameSound.tsx",import.meta.url),"utf8");
assert(hook.includes('enabledRef.current&&!document.hidden')&&hook.includes('},[getEngine]);'),"mute cannot recreate gameplay callbacks and reset game effects");
assert(hook.includes("active.current=false"),"late callbacks after unmount are silent");
console.log("PASS Mini Game audio: original cues, gesture-only initialization, mute/disposal, unavailable audio fallback and valid gameplay events");
