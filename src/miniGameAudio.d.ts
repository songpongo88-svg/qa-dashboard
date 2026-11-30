export const GAME_SOUND_KEY:string;
export type GameCue="start"|"flip"|"match"|"mismatch"|"slide"|"win"|"timeout";
export const GAME_CUES:readonly GameCue[];
export function createGameSound(makeContext:()=>AudioContext|null):{
  play:(cue:GameCue)=>void;
  unlock:()=>void;
  setEnabled:(enabled:boolean)=>void;
  dispose:()=>void;
};
