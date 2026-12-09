import React, { useState, useId } from "react";
import MiningBoostArt from "./MiningBoostArt";
import {transactionText} from "./sparksTransactionText.mjs";
import {splitCheckinHistory,splitAngelHistory} from "./sparksCheckinHistory.mjs";
import type { SparksHistoryItem } from "./qaSparksStore";
import {isItemHistoryEntry,itemHistoryLabel,itemHistoryDeltaText,historyArtworkKey} from "./sparksItemHistory.mjs";

const REQUEST_RESULTS: Record<string, string> = {
  approved: "คำขอได้รับอนุมัติ",
  paid: "โอนเงินสำเร็จ",
  delivered: "ส่งสิทธิ์เรียบร้อยแล้ว",
  rejected: "คำขอไม่ได้รับอนุมัติ",
};

// Present legacy ledger wording without rewriting stored history or audit notes.
export function memberHistoryText(item: SparksHistoryItem, reversedTestIds: ReadonlySet<string> = new Set()) {
  const transferId = item.id.match(/^peer-transfer-(?:in|out)-([a-f0-9-]{36})$/i)?.[1];
  if (item.source === "sparks-peer-transfer" && transferId && reversedTestIds.has(transferId)) return {
    title: "รายการโอนทดลอง (ปรับคืนแล้ว)",
    detail: "รายการนี้ถูกปรับคืนเต็มจำนวนแล้ว และไม่มีผลค้างอยู่ในยอด Sparks ปัจจุบัน",
    note: item.detail,
  };
  if (item.source === "sparks-peer-transfer-test-reversal") return {
    title: item.title,
    detail: item.detail,
    note: "บันทึกปรับคืนรายการทดลอง โดยคงประวัติการโอนเดิมไว้",
  };
  if (item.source === "special-reward-admin") {
    const suffix = item.title.match(/\s+·\s+(approved|paid|delivered|rejected)$/i);
    const legacy = item.detail.match(/^Admin บันทึกสถานะ:?\s+(approved|paid|delivered|rejected)$/i);
    const status = (suffix?.[1] || legacy?.[1] || "").toLowerCase();
    if (REQUEST_RESULTS[status]) return {
      title: suffix ? item.title.slice(0, suffix.index) : item.title,
      detail: REQUEST_RESULTS[status],
      note: legacy || !item.detail.trim() ? "" : item.detail,
    };
  }
  if (item.source === "special-reward" && / Request$/.test(item.title)) return {
    title: item.title.replace(/ Request$/, ""),
    detail: "ส่งคำขอแล้ว · รอตรวจสอบ",
    note: item.detail === "ส่งคำขอให้ Admin ตรวจสอบ" ? "" : item.detail,
  };
  if (item.source === "reward-payout" && item.title === "TrueMoney 20 THB Paid") return {
    title: "TrueMoney 20 บาท",
    detail: "โอนเงิน TrueMoney 20 บาทสำเร็จ",
    note: item.detail === "Admin ยืนยันโอน TrueMoney 20 บาทสำเร็จ" ? "" : item.detail,
  };
  return { ...transactionText(item), note: "" };
}

// Reuse catalog artwork wherever possible. Vector illustrations remain sharp at small sizes.
function HistoryArtwork({kind}:{kind:string}){
 const uid=useId().replace(/:/g,"");
 const g=(s:string)=>"url(#"+uid+s+")";
 const sources:Record<string,string>={christmas:"/games/christmas-lucky-draw/gift.svg",money:"/rewards/truemoney-20.webp",bear:"/images/butterbear-golden-bakery-card.webp",netflix:"https://cdn.jsdelivr.net/npm/simple-icons@14.15.0/icons/netflix.svg",seven:"https://mpics.mgronline.com/pics/Images/567000007860201.JPEG"};
 const [failed,setFailed]=useState(false);
 if(kind==="boost")return <MiningBoostArt/>;
 if(Object.hasOwn(sources,kind)&&!failed)return <img src={sources[kind]} alt="" onError={()=>setFailed(true)}/>;
 if(["check","profile","lottery","transfer","amazon","punthai","pass","typing"].includes(kind))return <span className={"qa-history-artwork qa-history-artwork--"+kind}/>;
 return <svg viewBox="0 0 64 64" aria-hidden="true">
 <defs><linearGradient id={uid+"gold"} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#fff8bd"/><stop offset=".42" stopColor="#ffcf51"/><stop offset=".78" stopColor="#c7831b"/><stop offset="1" stopColor="#ffdc75"/></linearGradient><linearGradient id={uid+"purple"} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#d7a9ff"/><stop offset=".5" stopColor="#8b4ce7"/><stop offset="1" stopColor="#402178"/></linearGradient><linearGradient id={uid+"wood"} x1="0" y1="0" x2="1" y2="0"><stop stopColor="#6d361a"/><stop offset=".5" stopColor="#e8ad69"/><stop offset="1" stopColor="#9b5124"/></linearGradient><filter id={uid+"shadow"} x="-40%" y="-40%" width="180%" height="180%"><feDropShadow dx="0" dy="2" stdDeviation="1.4" floodColor="#392257" floodOpacity=".4"/></filter></defs>
 <g filter={g("shadow")}>{kind==="mining"?<><path d="M18 55 45 14" stroke={g("wood")} strokeWidth="10" strokeLinecap="round"/><path d="M7 14Q29-2 51 14Q60 23 57 40Q46 23 34 21Q20 17 7 22Z" fill={g("gold")} stroke="#ad701d" strokeWidth="1.4"/><path d="m39 43 7-9 8 9-8 15Z" fill={g("purple")} stroke="#e3c8ff" strokeWidth="1.2"/><path d="m43 40 3-6 3 10-3 14Z" fill="#e6bcff"/></>:kind==="shield"?<><path d="M32 4 55 13V29Q55 46 32 59Q9 46 9 29V13Z" fill={g("gold")}/><path d="M32 10 49 17V29Q49 42 32 52Q15 42 15 29V17Z" fill={g("purple")}/><path d="M32 19Q24 19 24 29V35L20 39H44L40 35V29Q40 19 32 19ZM28 42Q32 49 36 42" fill={g("gold")}/></>:kind==="game"?<><path d="M16 17Q32 13 48 17Q57 20 61 46Q60 56 51 51L42 41H22L13 51Q4 56 3 46Q7 20 16 17Z" fill={g("purple")} stroke="#d8b6ff" strokeWidth="1.5"/><path d="M18 24V38M11 31H25" stroke="#fff2b6" strokeWidth="5" strokeLinecap="round"/><circle cx="44" cy="25" r="4" fill="#ffdb58"/><circle cx="51" cy="33" r="4" fill="#fbb4f0"/></>:<path d="M36 3 10 37H29L23 61 55 24H36L42 3Z" fill={g("gold")} stroke="#d79d30" strokeWidth="1.5"/>}</g></svg>;
}

function formatDate(date: string) {
  const parsed = new Date(date);
  return Number.isFinite(parsed.getTime()) ? parsed.toLocaleString("th-TH", {
    timeZone: "Asia/Bangkok", day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit", hour12: false,
  }) : date;
}

type HistoryFilter = "all" | "earn" | "spend" | "items";
const HISTORY_FILTERS: {key: HistoryFilter; label: string}[] = [
  {key:"all",label:"ทั้งหมด"},
  {key:"earn",label:"ได้รับ (+)"},
  {key:"spend",label:"ใช้ไป (−)"},
  {key:"items",label:"Item ทุกชนิด"}
];

/**
 * The same cards are used in the Overview half-column and full History tab.
 * Search and pagination only work on already loaded entries, never trigger
 * extra Firestore reads or change wallet/ledger data.
 */
export default function SparksHistory({ history, large = false }: {
  history: SparksHistoryItem[]; large?: boolean;
}) {
  const [filter, setFilter] = useState<HistoryFilter>("all");
  const [search, setSearch] = useState("");
  const pageSize = large ? 12 : 4;
  const [visibleCount, setVisibleCount] = useState(pageSize);
  const query = search.trim().toLocaleLowerCase("th-TH");
  const reversedTestIds = new Set(history.filter(item => item.source === "sparks-peer-transfer-test-reversal")
    .map(item => item.id.match(/^peer-transfer-test-(?:refund|reversal)-([a-f0-9-]{36})$/i)?.[1])
    .filter((id): id is string => Boolean(id)));
  const displayedHistory: SparksHistoryItem[] = splitAngelHistory(splitCheckinHistory(history));
  const visible = displayedHistory.filter(item => {
    if (filter === "items" && !isItemHistoryEntry(item)) return false;
    if (filter === "earn" && !(item.amount > 0)) return false;
    if (filter === "spend" && !(item.amount < 0)) return false;
    if (!query) return true;
    const display = memberHistoryText(item, reversedTestIds);
    const itemAudit = itemHistoryLabel(item);
    const searchable = [
      display.title,display.detail,display.note,itemAudit?.name,
      itemAudit?.action,itemAudit?.extra,item.source,formatDate(item.createdAt)
    ].filter(Boolean).join(" ").toLocaleLowerCase("th-TH");
    return searchable.includes(query);
  });
  const page = visible.slice(0, visibleCount);
  const remaining = visible.length - page.length;
  const selectFilter = (next: HistoryFilter) => {
    setFilter(next);
    setVisibleCount(pageSize);
  };
  const updateSearch = (value: string) => {
    setSearch(value);
    setVisibleCount(pageSize);
  };
  const clearFilters = () => {
    setFilter("all");
    setSearch("");
    setVisibleCount(pageSize);
  };

  return <section className={"qa-sparks-history-wrap qa-sparks-history-cards" +
    (large ? " qa-sparks-history-wrap--large" : "")} aria-label="ประวัติ QA Sparks">
    <div className="qa-sparks-history-toolbar">
      <div className="qa-sparks-history-filters" role="group" aria-label="กรองประวัติ Sparks">
        {HISTORY_FILTERS.map(({key,label}) =>
          <button key={key} type="button" className={filter === key ? "active" : ""}
            aria-pressed={filter === key} onClick={() => selectFilter(key)}>{label}</button>
        )}
      </div>
      {history.length > 0 && <label className="qa-sparks-history-search">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"
          strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <circle cx="10.7" cy="10.7" r="6.4"/><path d="m15.5 15.5 5 5"/>
        </svg>
        <span className="sr-only">ค้นหาประวัติจากรายการที่โหลดมา</span>
        <input type="search" value={search} onChange={e=>updateSearch(e.target.value)}
          placeholder="ค้นหาชื่อ Item หรือรายการ..." autoComplete="off"/>
      </label>}
    </div>
    {history.length > 0 && <p className="qa-sparks-history-count" role="status">
      พบ <strong>{visible.length.toLocaleString("th-TH")}</strong> รายการ
      <span> · แสดง {page.length.toLocaleString("th-TH")} รายการจากประวัติที่โหลดมา</span>
    </p>}
    {page.length > 0 ? <ol className="qa-sparks-history-list" aria-label="รายการประวัติ">
      {page.map(item => {
        const text = memberHistoryText(item, reversedTestIds);
        const itemAudit = itemHistoryLabel(item);
        const delta = itemAudit ? itemHistoryDeltaText(item) : "—";
        const hasSparks = item.amount !== 0;
        const hasItemQuantity = delta !== "—";
        const tone = item.amount > 0 || delta.startsWith("+")
          ? "positive" : item.amount < 0 || delta.startsWith("-") ? "negative" : "neutral";
        const balance = item.balanceAfter === null || item.balanceAfter === undefined
          ? "ไม่มีข้อมูลยอดคงเหลือ" : item.balanceAfter.toLocaleString("en-US") + " Sparks";
        return <li key={item.id} className="qa-sparks-history-entry" data-history-source={item.source}>
          <div className="qa-sparks-history-entry-row">
            <span className={"qa-sparks-history-entry-symbol qa-history-art-tile " + tone} data-history-art={historyArtworkKey(item)} aria-hidden="true">
              <HistoryArtwork key={historyArtworkKey(item)} kind={historyArtworkKey(item)}/>
            </span>
            <div className="qa-sparks-history-entry-main">
              <strong className="qa-sparks-history-entry-title">{itemAudit?.name || text.title}</strong>
              <div className="qa-sparks-history-entry-meta">
                <time dateTime={item.createdAt}>{formatDate(item.createdAt)}</time>
                {itemAudit && <span className="qa-sparks-history-action">{itemAudit.action}</span>}
              </div>
            </div>
            <div className="qa-sparks-history-entry-changes" aria-label="ยอดเปลี่ยนแปลง">
              {hasSparks && <strong className={"qa-sparks-history-change " + (item.amount > 0 ? "positive" : "negative")}>
                {item.amount > 0 ? "+" : ""}{item.amount.toLocaleString("en-US")} Sparks
              </strong>}
              {hasItemQuantity && <span className={"qa-sparks-history-change item " +
                (delta.startsWith("+") ? "positive" : delta.startsWith("-") ? "negative" : "neutral")}>
                {delta} Item
              </span>}
              {!hasSparks && !hasItemQuantity && <span className="qa-sparks-history-change neutral">
                อัปเดตสถานะ
              </span>}
            </div>
          </div>
          {(text.detail || text.note || itemAudit?.extra || item.derived) && <div className="qa-sparks-history-entry-details">
            {text.detail && <p>{text.detail}</p>}
            {text.note && <p>หมายเหตุ: {text.note}</p>}
            {itemAudit?.extra && <p>{itemAudit.extra}</p>}
            {item.derived && <p>แสดงตามวันหมดอายุใน Item · ไม่ได้สร้างธุรกรรมย้อนหลัง</p>}
          </div>}
          <div className="qa-sparks-history-entry-footer">
            <span>{item.checkinComponent==="base"?"ยอดหลังรางวัลพื้นฐาน (คำนวณ)": "ยอดคงเหลือหลังรายการ"}</span><strong>{balance}</strong>
          </div>
        </li>;
      })}
    </ol> : <div className="qa-sparks-history-empty-state" role="status">
      <strong>{history.length === 0 ? "ยังไม่มีประวัติการได้รับหรือใช้ Sparks" : "ไม่พบรายการที่ตรงกับการค้นหา"}</strong>
      <span>{history.length === 0 ? "เมื่อมีการรับคะแนนหรือใช้ Item ประวัติจะปรากฏที่นี่" :
        "ลองเลือกตัวกรองอื่นหรือล้างคำค้นหา"}</span>
      {history.length > 0 && <button type="button" onClick={clearFilters}>แสดงรายการทั้งหมด</button>}
    </div>}
    {remaining > 0 && <div className="qa-sparks-history-more">
      <button type="button" onClick={() => setVisibleCount(count=>count+pageSize)}>
        ดูเพิ่มเติมอีก {Math.min(pageSize,remaining)} รายการ
      </button>
      <span>จากทั้งหมด {visible.length.toLocaleString("th-TH")} รายการ</span>
    </div>}
    {visibleCount > pageSize && visible.length > pageSize && <button
      type="button" className="qa-sparks-history-collapse"
      onClick={() => setVisibleCount(pageSize)}>แสดงน้อยลง</button>}
  </section>;
}
