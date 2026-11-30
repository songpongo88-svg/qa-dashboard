// Isolated sandbox, no network or actual wallet operations.
export const RULES=Object.freeze({start:"2026-12-01",end:"2026-12-25",cost:2,prize:100,max:5,size:100,startingBalance:120});
export const SYMBOLS=["Gift Box","Christmas Bell","Christmas Tree","Snow Globe","Gingerbread","Reindeer","Stocking","Christmas Ball","Candy Cane","Christmas Wreath","Golden Star","Christmas Candle"];
export function randomIndex(n){return Math.floor(Math.random()*n)}
export function bangkokDate(date=new Date()){return new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Bangkok",year:"numeric",month:"2-digit",day:"2-digit"}).format(date)}
export function nextDate(day){const d=new Date(day+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+1);return d.toISOString().slice(0,10)}
export function newGame(random=randomIndex){return {version:1,day:RULES.start,balance:RULES.startingBalance,lucky:random(SYMBOLS.length),winner:1+random(RULES.size),opened:[],history:[]}}
export function advance(state,day,random=randomIndex){if(day<state.day)throw Error("Cannot move backwards");if(day===state.day)return state;return {...state,day,winner:1+random(RULES.size),opened:[]}}
export function openTicket(state,ticket,random=randomIndex){
 if(state.day<RULES.start||state.day>RULES.end)throw Error("กิจกรรมยังไม่เปิดหรือสิ้นสุดแล้ว");
 if(!Number.isInteger(ticket)||ticket<1||ticket>RULES.size)throw Error("หมายเลขฉลากไม่ถูกต้อง");
 if(state.opened.some(x=>x.ticket===ticket))throw Error("ฉลากนี้เปิดแล้ว");
 if(state.opened.length>=RULES.max)throw Error("ใช้สิทธิ์ครบแล้ว");
 if(state.balance<RULES.cost)throw Error("Sparks ทดลองไม่เพียงพอ");
 const won=ticket===state.winner, offset=1+random(SYMBOLS.length-1),symbol=won?state.lucky:(state.lucky+offset)%SYMBOLS.length;
 const result={ticket,symbol,won,day:state.day};
 const afterCost=state.balance-RULES.cost,balance=afterCost+(won?RULES.prize:0);
 const history=[...state.history,{day:state.day,ticket,amount:-RULES.cost,balance:afterCost},...(won?[{day:state.day,ticket,amount:RULES.prize,balance}]:[])];
 return {state:{...state,balance,opened:[...state.opened,result],history},result};
}
