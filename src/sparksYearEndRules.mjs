// Bangkok local deadlines; shared by UI and authoritative server handlers.
export const MINING_CLOSE=Date.parse("2026-12-31T16:00:00+07:00");
export const TREASURE_CLOSE=Date.parse("2027-01-01T00:00:00+07:00");
export const miningSeasonOpen=(now=Date.now())=>now<MINING_CLOSE;
export const treasureSeasonOpen=(now=Date.now())=>now<TREASURE_CLOSE;
export function closureNoticePhase(now=Date.now()){
  if(now>=TREASURE_CLOSE)return null;
  if(now>=Date.parse("2026-12-31T00:00:00+07:00"))return "final-day";
  if(now>=Date.parse("2026-12-24T00:00:00+07:00"))return "advance";
  return null;
}
