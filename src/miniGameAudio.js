// Short original sound effects, synthesized locally with Web Audio. No network or game state dependencies.
export const GAME_SOUND_KEY="qa-sparks-mini-game-sound-v1";
export const GAME_CUES=Object.freeze(["start","flip","match","mismatch","slide","win","timeout"]);
export function createGameSound(makeContext){
  let context=null,master=null,enabled=true,version=0,noiseBuffer=null;
  function ensure(){
    if(!enabled)return null;
    if(context&&context.state!=="closed")return context;
    try{
      const ctx=makeContext();
      if(!ctx)return null;
      context=ctx;master=ctx.createGain();master.gain.value=.55;master.connect(ctx.destination);
      noiseBuffer=null;return ctx;
    }catch{return null;}
  }
  function unlock(){
    const ctx=ensure();
    if(!ctx||ctx.state==="running")return;
    try{const result=ctx.resume();result?.catch(()=>{});}catch{}
  }
  function tone(ctx,at,duration,from,to,volume,type="sine"){
    const oscillator=ctx.createOscillator(),gain=ctx.createGain();
    oscillator.type=type;
    oscillator.frequency.setValueAtTime(from,at);
    oscillator.frequency.exponentialRampToValueAtTime(to,at+duration);
    gain.gain.setValueAtTime(.0001,at);
    gain.gain.exponentialRampToValueAtTime(volume,at+.006);
    gain.gain.exponentialRampToValueAtTime(.0001,at+duration);
    oscillator.connect(gain);gain.connect(master);
    oscillator.onended=()=>{oscillator.disconnect();gain.disconnect();};
    oscillator.start(at);oscillator.stop(at+duration+.012);
  }
  function texture(ctx,at,duration,frequency,volume){
    if(!noiseBuffer){
      noiseBuffer=ctx.createBuffer(1,Math.ceil(ctx.sampleRate*.18),ctx.sampleRate);
      const samples=noiseBuffer.getChannelData(0);
      for(let i=0;i<samples.length;i++)samples[i]=Math.random()*2-1;
    }
    const source=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();
    source.buffer=noiseBuffer;filter.type="bandpass";filter.frequency.value=frequency;filter.Q.value=.65;
    gain.gain.setValueAtTime(.0001,at);gain.gain.exponentialRampToValueAtTime(volume,at+.006);
    gain.gain.exponentialRampToValueAtTime(.0001,at+duration);
    source.connect(filter);filter.connect(gain);gain.connect(master);
    source.onended=()=>{source.disconnect();filter.disconnect();gain.disconnect();};
    source.start(at);source.stop(at+duration+.005);
  }
  function render(cue,ctx){
    const t=ctx.currentTime+.012;
    switch(cue){
      case "start":tone(ctx,t,.085,440,480,.105,"triangle");tone(ctx,t+.09,.12,660,690,.09);break;
      case "flip":texture(ctx,t,.075,2100,.12);tone(ctx,t+.035,.045,280,195,.055,"triangle");break;
      case "match":tone(ctx,t+.045,.12,659,660,.10);tone(ctx,t+.12,.19,880,882,.10);break;
      case "mismatch":tone(ctx,t+.045,.09,350,275,.08,"triangle");tone(ctx,t+.12,.12,270,220,.07);break;
      case "slide":texture(ctx,t,.09,760,.10);tone(ctx,t+.058,.055,195,130,.075,"triangle");break;
      case "win":for(const [i,hz] of [523,659,784,1047].entries())tone(ctx,t+i*.115,.23,hz,hz,.10);break;
      case "timeout":tone(ctx,t,.15,392,330,.08,"triangle");tone(ctx,t+.16,.22,294,196,.075);break;
    }
  }
  function play(cue){
    if(!GAME_CUES.includes(cue)||!enabled)return;
    const ctx=ensure();if(!ctx)return;
    const stamp=version;
    const run=()=>{if(enabled&&version===stamp&&context===ctx&&ctx.state==="running"){try{render(cue,ctx);}catch{/* Audio must never interrupt gameplay. */}}};
    if(ctx.state==="running"){run();return;}
    try{Promise.resolve(ctx.resume()).then(run,()=>{});}catch{}
  }
  function setEnabled(next){
    enabled=Boolean(next);version++;
    try{if(master)master.gain.setValueAtTime(enabled?.55:0,context.currentTime);}catch{}
    // Closing the context cancels all scheduled notes; re-enabling creates a fresh one.
    if(!enabled)dispose();
  }
  function dispose(){
    version++;const ctx=context;context=null;master=null;noiseBuffer=null;
    try{if(ctx&&ctx.state!=="closed")ctx.close()?.catch(()=>{});}catch{}
  }
  return {play,unlock,setEnabled,dispose};
}
