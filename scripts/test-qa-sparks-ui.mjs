// This regression test intentionally exercises the original Firebase implementation
// even when the Vercel branch deployment is configured for Supabase read-only preview.
process.env.SPARKS_DATA_BACKEND = "firebase";
process.env.SPARKS_CLOUD_READ_ONLY = "0";
import assert from "node:assert/strict";
import { readFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import React, { act } from "react";
import { JSDOM } from "jsdom";
import { getTypingReliefPricing } from "../src/typingReliefPricing.mjs";
import { historyArtworkKey } from "../src/sparksItemHistory.mjs";
for(const [entry,expected] of [
 [{source:"mini-game-mining",amount:128},"mining"],
 [{source:"mini-game-crab-color",amount:28},"game"],
 [{source:"daily-checkin-phase2",title:"Daily Check-in Reward",amount:50},"check"],
 [{source:"christmas-lucky-draw",amount:-2},"christmas"],
 [{source:"christmas-lucky-draw",amount:100},"christmas"],
 [{source:"reward-redemption",rewardId:"netflix-1m",amount:-15000},"netflix"],
 [{source:"reward-refund",rewardId:"announcement-shield",amount:50},"shield"],
 [{source:"mining-boost-purchase",amount:-25},"boost"],
 [{source:"sparks-peer-transfer",amount:-20},"transfer"],
 [{source:"qa-lottery",amount:100},"lottery"],
 [{source:"old-entry",title:"15-Puzzle Reward"},"game"],
 [{source:"unknown",amount:0},"sparks"]
])assert.equal(historyArtworkKey(entry),expected,"History icon reflects actual reward or activity, not transaction sign");


await mkdir(resolve("node_modules/.cache"), {recursive:true});
const folder=await mkdtemp(resolve("node_modules/.cache/qa-sparks-ui-"));
const dom=new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url:"https://qa-dashboard.test/?tab=qa-sparks",pretendToBeVisual:true
});
for(const key of ["window","document","HTMLElement","MutationObserver","Event","MouseEvent","Image"])globalThis[key]=dom.window[key];
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
/* This integration fixture exercises the November Phase 2 calendar and active November promotions,
   not the wall-clock date on the build machine. */
const RealDate=globalThis.Date;
const fixtureTime=RealDate.parse("2026-11-30T05:00:00Z");
globalThis.Date=class extends RealDate {
  constructor(...args){super(...(args.length?args:[fixtureTime]));}
  static now(){return fixtureTime;}
};
const {createRoot}=await import("react-dom/client");
const root=createRoot(document.querySelector("#root"));
try{
  const css=await readFile("src/qaSparks.css","utf8");
  const productCss=await readFile("src/qaSparksProductCards.css","utf8");
  const questLayout=productCss.slice(productCss.indexOf("/* Quest Center: approved full-artwork layout"));
  assert.match(questLayout,/background-size:contain!important/,"quest artwork must not be cropped");
  assert.match(questLayout,/grid-template-rows:154px minmax\(38px,auto\) 22px minmax\(24px,auto\)/,"equal aligned desktop quest rows");
  assert.match(questLayout,/grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/,"two columns on small screens");
  assert.match(questLayout,/object-fit:contain!important/,"Final Collection artwork fits within its bounds");
  assert.doesNotMatch(questLayout,/\.qa-sparks-reward-grid/,"quest-only style scope");
  assert.match(css,/--qa-theme-700/, "QA Sparks accent must inherit live QA theme color");
  assert.match(css,/--qa-theme-900/, "QA Sparks active navigation/panels inherit selected theme");
  assert.match(css,/@media \(max-width: 850px\)/, "responsive layout required");

  const store = await readFile("src/qaSparksStore.ts", "utf8");
  const modal = await readFile("src/FirstLoginSparksModal.tsx", "utf8");
  assert.match(store, /runTransaction/, "first-login reward must be persisted atomically");
  assert.match(store, /first-login-welcome-v1/, "first login grant must have a stable id");
  assert.match(store, /"history"/, "Sparks history records must be persisted");
  assert.match(store, /FIRST_LOGIN_REWARDS/, "prize amounts must have an explicit maximum");
  assert.match(modal, /FRUIT_CARDS\.map/, "render ten actual fruit cards");
  assert.match(modal, /claimFirstLoginSparks/, "fruit click must grant a persisted prize");
  assert.match(modal, /getSparksAccount/, "popup must check existing claim");
  assert.match(css, /qa-sparks-fruit-photo/, "fruit cards need image presentation");
    const sparksAdmin = await readFile("src/SparksAdminPanel.tsx", "utf8");
  const sparksAdminApi = await readFile("api/sparks-admin.js", "utf8");
  const tracker = await readFile("src/TrueMoneyTracker.tsx", "utf8");
  assert.match(tracker, /RewardActionConfirmModal/, "TrueMoney payout confirmation uses the shared branded dialog");
  assert.match(tracker, /data-truemoney-paid-action/, "payout button opens a review dialog");
  assert.match(tracker, /onConfirm=\{\(\)=>void markPaid\(\)\}/, "the confirm action executes the server-authorized payout");
  assert.match(tracker, /mark-truemoney-paid/, "payout keeps its original server action");
  assert.doesNotMatch(tracker, /window\.confirm/, "native browser confirmation is not allowed");
  assert.match(sparksAdmin, /fetchStoredUserProfiles/, "Sparks admin list must reuse QA User Management when the server is unavailable");
  assert.match(sparksAdmin, /setAdminReady\(false\)/, "Sparks adjustment must be disabled if the server is unavailable");
  assert.match(sparksAdmin, /disabled=\{!adminReady/, "mutation controls must be disabled without server authorization");
  assert.match(sparksAdminApi, /FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON/, "Sparks admin should support dedicated Firebase service credentials");

  assert.match(sparksAdmin, /\/api\/sparks-admin/, "admin management must use server API");
  assert.match(sparksAdmin, /request\("adjust"/, "adjustments must use server API");
  assert.match(sparksAdmin, /request\("history"/, "admin can review other users' histories");
  assert.match(sparksAdmin, /refund/, "reward refund action must be available");
  assert.match(sparksAdminApi, /authorizeAdmin/, "server must authorize each admin request");
  assert.match(sparksAdmin, /isFirestoreQuotaError/, "quota errors must be distinguished from expired sessions");
  assert.match(sparksAdmin, /getDocsFromCache/, "offline wallet fallback must use Firestore local cache without network reads");
  assert.doesNotMatch(sparksAdmin, /await getDocs\(collection\(firebaseDb, "qa_sparks_wallets"\)\)/, "fallback may not fetch full wallet collection from network");
  assert.match(sparksAdmin, /balanceKnown/, "cached balances and unknown balances must be visibly distinguished");
  assert.match(sparksAdmin, /ยอดที่เคยโหลดไว้ ไม่ใช่ยอดเรียลไทม์/, "cached values must clearly state that they are not current");
  assert.match(sparksAdmin, /rememberBalances/, "successful admin reads must keep a short-lived session cache");
  assert.match(sparksAdmin, /selected\.balanceKnown/, "user detail should show known cached balances during quota outage");
  const qaSparksSource = await readFile("src/QASparks.tsx", "utf8");
  assert.ok(qaSparksSource.includes('<SparksWelcomeQuests key={username+":"+sparksSessionId}'),
    "Both welcome quests must be offered after reaching the authenticated Sparks tab");
  assert.match(qaSparksSource, /SPARKS_WELCOME_OPEN_EVENT/, "unclaimed welcome quests must be reachable from Quest Center");
  assert.ok(qaSparksSource.includes('username && active && import.meta.env?.VITE_SPARKS_CLOUD_READ_ONLY !== "1"'),
    "first-login cards must never appear for anonymous users or read-only preview");
  assert.match(qaSparksSource, /ownAccount=\{ownAccountSnapshot\}/, "the administrator's existing personal wallet is available for read-only fallback");
  assert.match(qaSparksSource, /useMemo/, "personal wallet snapshot is stable across QA Sparks rerenders");
  const membershipSource = await readFile("src/SparksMembership.tsx", "utf8");
  assert.match(membershipSource, /getSparksMemberLevel/, "Member Level must derive from annual earned points");
  assert.match(qaSparksSource, /MemberJourney/, "Overview must show the current membership card");
  assert.match(membershipSource, /SPARKS_TOP_LEVEL_POINTS/, "500k highest tier must be described without a balance cap");
  assert.match(qaSparksSource, /view === "overview" && walletLoaded \? <MemberJourney/, "only show a verified member card after a wallet load");
  assert.match(sparksAdmin, /request\("reauth"/, "stale admin policy can be verified using QA password");
  assert.match(sparksAdmin, /type="password"/, "QA password re-verification must use masked password control");
  assert.match(sparksAdmin, /profiles\.filter\(\(profile\)/, "fallback directory must exclude suspended accounts");
  assert.match(sparksAdminApi, /isSuspendedProfile/, "server must filter suspended QA users");
  assert.match(sparksAdminApi, /requireActiveTarget/, "server rejects crediting suspended accounts");
  assert.match(sparksAdminApi, /qa_sparks_admin_session_grants/, "password verification must be scoped to Sparks admin without modifying central QA sessions");
  assert.match(sparksAdminApi, /qa_user_sessions/, "server must verify the stored session");
  assert.match(sparksAdminApi, /GOOGLE_SERVICE_ACCOUNT_JSON/, "writes use server-only credentials");
  assert.match(sparksAdminApi, /:commit/, "wallet and ledger updates must commit atomically");
  assert.match(sparksAdminApi, /currentDocument/, "write must reject stale wallet/history versions");
  const { default: adminApi } = await import("../api/sparks-admin.js");
  let accessStatus = 0;
  let accessPayload = null;
  const response = {
    setHeader() {},
    status(code) { accessStatus = code; return this; },
    json(value) { accessPayload = value; return value; },
  };
  await adminApi({ method: "POST", body: { action: "list", actorUsername: "ordinary-user", sessionId: "ordinary-unknown-session" } }, response);
  assert.equal(accessStatus, 403, "non-admin cannot request another user's wallets");
  assert.ok(accessPayload.error, "unauthorized request returns an error");
  const app=await readFile("src/App.tsx","utf8");
  assert.doesNotMatch(app, /<FirstLoginSparksModal/,
    "global QA Dashboard login must not trigger Sparks first-login before Supabase auth");
  for(const piece of [
    '"qa-sparks"', 'import QASparks from "./QASparks"',
    'key: "qa-sparks"', 'icon: "gift"', '<QASparks active=',
  ])assert.ok(app.includes(piece),"App must register QA Sparks navigation: "+piece);
  const rewardsGroup=app.indexOf('id: "rewards"');
  const systemGroup=app.indexOf('id: "system"');
  const accountGroup=app.indexOf('id: "account"');
  assert.ok(rewardsGroup>=0 && systemGroup>rewardsGroup && accountGroup>systemGroup, "Rewards is its own sidebar section");
  assert.ok(app.slice(rewardsGroup,systemGroup).includes('key: "qa-sparks"'), "QA Sparks belongs in Rewards");
  assert.ok(!app.slice(systemGroup,accountGroup).includes('key: "qa-sparks"'), "QA Sparks must not be in System");

  const compiled=resolve(folder,"QASparks.mjs");
  await build({
    entryPoints:["src/QASparks.tsx"],outfile:compiled,
    bundle:true,platform:"node",format:"esm",packages:"external",
    loader:{".css":"empty"},logLevel:"silent"
  });
  const {default:QASparks}=await import(pathToFileURL(compiled).href);
  await act(async()=>root.render(React.createElement(QASparks,{displayName:"QA Staff"})));
  const main=document.querySelector('[data-qa-sparks="true"]');
  assert.ok(main, "dedicated QA Sparks page rendered");
  assert.equal(main.getAttribute("data-sparks-data-mode"),"not-configured", "must not claim actual ledger data");
  assert.ok(main.textContent.includes("My QA Sparks / Reward Center"));
  const item = main.querySelector('[data-reward-item="typing-relief"]');
  const questCard = main.querySelector('[data-quest-item="daily-checkin"]');
  assert.ok(questCard, "Quest Center must display Daily Check-in in Overview");
  const profileQuest = main.querySelector('[data-quest-item="profile-makeover"]');
  assert.ok(profileQuest, "Profile Makeover quest is listed in Overview");
  assert.ok(profileQuest.textContent.includes("+150"));
  assert.ok(profileQuest.querySelector(".qa-sparks-mini-hint"),"profile status occupies the same footer row as other quest cards");
  const trueMoneyReward = main.querySelector('[data-reward-item="truemoney-20"]');
  assert.ok(trueMoneyReward, "TrueMoney Reward item is listed alongside Typing Relief");
  assert.ok(trueMoneyReward.classList.contains("qa-sparks-mini-item"), "TrueMoney uses mini slot");
  assert.ok(questCard.classList.contains("qa-sparks-mini-item"), "Daily Check-in uses mini slot");
  assert.ok(profileQuest.classList.contains("qa-sparks-mini-item"), "Profile Makeover uses mini slot");
  const lotteryQuest=main.querySelector('[data-quest-item="qa-lottery"]');
  assert.ok(lotteryQuest && lotteryQuest.classList.contains("qa-sparks-mini-item"), "QA Lottery uses the same compact Quest slot");
  const christmasQuest=main.querySelector('[data-quest-item="christmas-lucky-draw"]');
  assert.ok(christmasQuest?.classList.contains("qa-sparks-mini-item"),"Christmas Lucky Draw uses the shared Quest slot");
  assert.equal(christmasQuest.getAttribute("href"),"/games/christmas-lucky-draw/index.html","Christmas opens its dedicated game page");
  for(const selector of [".qa-sparks-mini-art",".qa-sparks-mini-name",".qa-sparks-mini-value",".qa-sparks-mini-hint",".qa-sparks-mini-corner"])
    assert.ok(christmasQuest.querySelector(selector),"Christmas uses shared layout "+selector);
  const christmasQuestArt=christmasQuest.querySelector(".qa-sparks-mini-art");
  assert.equal(christmasQuestArt.style.width,"","Christmas artwork inherits responsive shared width");
  assert.equal(christmasQuestArt.style.height,"","Christmas artwork inherits responsive shared height");
  assert.equal(main.querySelectorAll(".qa-sparks-quest-grid > .qa-sparks-mini-item").length,4,"only four Quests align in one grid");
  assert.equal(main.querySelector('[data-quest-item="spark-transfer"]'),null,"transfer does not duplicate the membership action in Quest Center");
  assert.equal(main.querySelectorAll(".qa-sparks-reward-grid .qa-sparks-mini-item").length,10, "Reward Center includes Special Membership Card, Mining Lucky Boost, Auto-Pass, Typing Relief, Shield, TrueMoney and four brand rewards");
  assert.ok(main.querySelector('[data-reward-item="mining-lucky-boost"]'),"Mining Lucky Boost 25 Sparks is present");
  const butterbearItem=main.querySelector('[data-reward-item="butterbear-special-card"]');
  assert.ok(butterbearItem?.classList.contains("qa-sparks-mini-item"),"Butterbear must occupy a compact Reward Center slot");
  assert.equal(butterbearItem.querySelector(".bb-full-artwork")?.getAttribute("src"),"/images/butterbear-golden-bakery-card.webp","Reward tile uses the approved artwork");
  assert.equal(butterbearItem.children.length,3,"Special card must have only artwork, title and value; shared CSS renders the single details CTA");
  assert.equal(butterbearItem.querySelector(".bb-reward-details"),null,"No duplicate details button");
  assert.equal(butterbearItem.querySelector(".qa-sparks-mini-name small")?.textContent,"Golden Bakery Edition","Edition subtitle is separate from the card title");
  await act(async()=>butterbearItem.dispatchEvent(new MouseEvent("click",{bubbles:true})));
  const bbDialog=document.querySelector(".bb-reward-dialog");
  assert.ok(bbDialog?.textContent.includes("Golden Bakery Edition"),"Special membership opens its own detail dialog");
  assert.ok(!bbDialog.textContent.includes("ยืนยันแลกซื้อบัตร"),"Unverified membership state must not expose purchase confirmation");
  await act(async()=>bbDialog.querySelector(".qa-benefits-close").dispatchEvent(new MouseEvent("click",{bubbles:true})));
  assert.equal(document.querySelector(".bb-reward-dialog"),null);
  const unifiedCenter=main.querySelector(".qa-premium-unified-center");
  assert.ok(unifiedCenter,"Overview uses a single approved Quest and Reward surface");
  assert.equal(unifiedCenter.children.length,2,"Quest and Reward are the only direct sections");
  assert.ok(unifiedCenter.children[0].classList.contains("qa-sparks-quest-center"),"Quest Center is first");
  assert.ok(unifiedCenter.children[1].querySelector(".qa-sparks-reward-grid"),"Reward Center follows Quest Center");
  assert.equal(main.querySelector(".qa-premium-banner"),null,"Overview has no hero banner");
  assert.equal(main.querySelector(".qa-sparks-history-wrap"),null,"Overview does not duplicate History");
  assert.ok(main.querySelector("#qa-sparks-tab-history"),"History remains accessible in its own tab");
  assert.equal(main.querySelector(".qa-sparks-quick-items"),null,"Overview does not duplicate My Items");
  assert.ok(main.querySelector("#qa-sparks-tab-items"),"Dedicated My Items tab remains accessible");
  assert.equal(main.querySelector(".qa-premium-brand"),null,"Overview hero has no duplicate brand");
  assert.equal(main.querySelector(".qa-premium-wallet"),null,"Overview hero has no duplicate wallet balance");
  const category=main.querySelector(".qa-sparks-shop-filters button:nth-child(2)");
  await act(async()=>category.dispatchEvent(new MouseEvent("click",{bubbles:true})));
  assert.equal(main.querySelector(".qa-sparks-reward-grid").dataset.rewardCategory,"food");
  await act(async()=>main.querySelector(".qa-sparks-shop-filters button").dispatchEvent(new MouseEvent("click",{bubbles:true})));
  assert.equal(main.querySelector(".qa-sparks-reward-grid").dataset.rewardCategory,"all");
  assert.ok(main.querySelector(".qa-sparks-reward-tagline"),"Shop subtitle is present");
  assert.match(css,/\.qa-sparks-reward-grid \.qa-sparks-mini-item\{width:100%/,
    "all product cards including nested TrueMoney must share full width");
  assert.doesNotMatch(css.slice(css.indexOf("/* Reward Center: unified premium product cards")),/\.qa-sparks-reward-grid>\.qa-sparks-mini-item/,
    "product rules must include nested TrueMoney tile");
  assert.ok(main.querySelector('[data-reward-item="announcement-shield"]'),"Announcement Shield 50 Sparks subscription appears in Reward Center");
  for (const id of ["punthai-65","netflix-1m","amazon-55","seven-100"]) assert.ok(main.querySelector(`[data-reward-item="${id}"]`), "new reward "+id+" renders in the compact grid");
  const displayedOrder=[...main.querySelectorAll(".qa-sparks-reward-grid .qa-sparks-mini-item")]
    .sort((a,b)=>Number(a.style.order)-Number(b.style.order))
    .map(item=>item.dataset.rewardItem);
  const coffeePromo=Date.now()>=Date.parse("2026-11-24T00:00:00+07:00")&&Date.now()<Date.parse("2026-12-01T00:00:00+07:00");
  assert.deepEqual(displayedOrder,coffeePromo?["amazon-55","punthai-65","seven-100","netflix-1m","truemoney-20","butterbear-special-card","qa-access-auto-pass","typing-relief","announcement-shield","mining-lucky-boost"]:["seven-100","netflix-1m","truemoney-20","amazon-55","punthai-65","butterbear-special-card","qa-access-auto-pass","typing-relief","announcement-shield","mining-lucky-boost"],
    "Reward Center must display all six rewards from most Sparks to least, including TrueMoney's displayed price");
  await act(async()=>main.querySelector('[data-reward-item="punthai-65"]').dispatchEvent(new MouseEvent("click",{bubbles:true})));
  const punthaiPopup=document.querySelector(".sr-modal");
  assert.ok(punthaiPopup && punthaiPopup.textContent.includes("รายละเอียดรางวัล"),
    "new reward details must read like a product promotion");
  assert.ok(punthaiPopup.textContent.includes(coffeePromo?"220":"6,500") && punthaiPopup.textContent.includes("65"),
    "product details show Sparks and benefit");
  assert.ok(!punthaiPopup.textContent.includes("วิธีใช้งาน Item") &&
    !punthaiPopup.textContent.includes("กดใช้ Item ก่อนวันหมดอายุ"),
    "purchasing must not show the redemption how-to");
  await act(async()=>punthaiPopup.querySelector(".sr-close").dispatchEvent(new MouseEvent("click",{bubbles:true})));
  assert.equal(document.querySelector(".sr-modal"),null);

  // The active calendar switches from Nov 9–22 to Nov 23–30 in Bangkok time.
  const phase2Active = Date.now() >= Date.parse("2026-11-22T17:00:00Z");
  assert.ok(questCard.textContent.includes("+50") && questCard.textContent.includes(phase2Active ? "23–30" : "9–22"));
  await act(async () => questCard.dispatchEvent(new MouseEvent("click",{bubbles:true})));
  const questDialog = document.querySelector(".qa-sparks-checkin-modal");
  assert.ok(questDialog, "Daily Check-in opens a calendar dialog");
  assert.equal(questDialog.querySelectorAll(".qa-sparks-checkin-day").length,phase2Active ? 8 : 14);
  assert.equal(questDialog.querySelectorAll(".qa-sparks-checkin-day:not(:disabled)").length,0, "unverified wallet can never claim");
  await act(async () => questDialog.querySelector(".qa-sparks-checkin-close").dispatchEvent(new MouseEvent("click",{bubbles:true})));
  assert.equal(document.querySelector(".qa-sparks-checkin-modal"),null);
  const autoPassItem=main.querySelector('[data-reward-item="qa-access-auto-pass"]');
  assert.ok(autoPassItem&&autoPassItem.textContent.includes("ฟรี 5 สิทธิ์"),
    "new QA Access Auto-Pass must show one-click five-unit free offer during promo");
  assert.equal(autoPassItem.classList.contains("qa-sparks-mini-item"),true);
  assert.ok(autoPassItem.textContent.includes("800 Sparks"),"QA Access 5 free rights are worth 800 Sparks");
  assert.ok(!autoPassItem.textContent.includes("รับฟรีแล้ว"),"redeemed status must appear inside item details only");
  assert.ok(autoPassItem.querySelector(".qa-auto-pass-card-original s"),"original offer value is crossed out");
  await act(async()=>autoPassItem.dispatchEvent(new MouseEvent("click",{bubbles:true})));
  const autoPassModal=document.querySelector(".qa-auto-pass-modal");
  assert.ok(autoPassModal&&autoPassModal.textContent.includes("Word Mode")&&autoPassModal.textContent.includes("Sentence Mode"));
  assert.ok(autoPassModal.textContent.includes("25 ธันวาคม 2026")&&autoPassModal.textContent.includes("160"));
  assert.ok(autoPassModal.querySelector("button:disabled"),"unverified users cannot claim Auto-Pass");
  await act(async()=>autoPassModal.querySelector(".qa-auto-pass-close").dispatchEvent(new MouseEvent("click",{bubbles:true})));
  assert.equal(document.querySelector(".qa-auto-pass-modal"),null);
  assert.ok(item, "Typing Relief must be a collectible clickable Item");
  assert.equal(item.tagName, "BUTTON", "whole Item must be clickable");
  assert.equal(item.getAttribute("aria-haspopup"), "dialog");
  const typingPrice = getTypingReliefPricing(Date.now());
  assert.ok(item.textContent.includes("Typing Relief") && item.textContent.includes(String(typingPrice.price)), "compact Item shows live server-contracted price");
  if (typingPrice.promoActive) {
    assert.ok(item.textContent.includes("ลด 70%"),"compact Item clearly marks new-purchase sale");
    assert.ok(item.querySelector(".qa-sparks-shop-price s")?.textContent.includes("150"),"Typing Relief regular price is crossed out");
    assert.ok(item.querySelector(".qa-sparks-shop-price strong")?.textContent.includes("45"),"Typing Relief sale price is visible");
  }
  assert.ok(!item.textContent.includes("ดูรายละเอียด"), "Item surface is image + name + price, details are in the popup");
  assert.ok(item.classList.contains("qa-sparks-mini-item"), "Typing Relief is rendered as a compact game slot");
  assert.ok(item.querySelector(".qa-sparks-mini-art"), "Typing Relief has a dedicated mini artwork square");
  assert.ok(!item.textContent.includes("วิธีใช้งาน") && !item.textContent.includes("เงื่อนไขสำคัญ"), "full explanations must not be displayed on the Item");
  assert.ok(!main.textContent.includes("สะสมได้ 10 สิทธิ์"), "inventory rules must live inside the modal, not the Item");
  const art = item.querySelector(typingPrice.promoActive ? ".qa-sparks-offer-art--typing" : ".qa-relief-art-svg");
  assert.ok(art, "the Item uses the approved promotional keyboard artwork or its regular artwork after the offer ends");

  await act(async () => item.dispatchEvent(new MouseEvent("click", {bubbles:true})));
  let detail = document.querySelector(".qa-sparks-reward-detail-modal");
  assert.ok(detail, "clicking Item opens the Reward Detail modal");
  assert.equal(detail.getAttribute("aria-modal"), "true");
  assert.ok(detail.querySelector('[data-reward-description="product"]') && detail.textContent.includes("เบาภารกิจพิมพ์ลง 60%"), "Reward Center presents product highlights");
  assert.ok(!detail.textContent.includes("วิธีใช้งาน Item"), "how-to steps are exclusive to owned Items");
  assert.ok(detail.textContent.includes("เงื่อนไขสำคัญ"), "reward rules belong inside the Detail modal");
  assert.ok(detail.textContent.includes("สะสมสิทธิ์ที่ยังไม่ได้ใช้ได้สูงสุด 10 สิทธิ์"), "10-ticket limit remains in product terms");
  assert.ok(detail.textContent.includes(String(typingPrice.price)), "the detail shows the current purchase price");
  if (typingPrice.promoActive) {
    const sale = detail.querySelector('[data-typing-relief-promo="70"]');
    assert.ok(sale && sale.textContent.includes("15 มกราคม 2027"),"promotion cutoff must be visible");
    assert.ok(detail.querySelector(".qa-relief-original-price")?.textContent.includes("150"),"old price must be struck through");
  } else {
    assert.equal(detail.querySelector('[data-typing-relief-promo="70"]'),null,
      "expired promotion must disappear automatically");
  }
  assert.ok(detail.textContent.includes("100") && detail.textContent.includes("40"), "the detail provides a 100-to-40 example");
  assert.ok(detail.textContent.includes("Word Mode"), "the reward's Word Mode restriction is explained");
  assert.ok(detail.textContent.includes("60%"), "Typing Relief must state a percentage, not a fixed 60 words");
  assert.ok(detail.textContent.includes("40"), "remaining words are shown in the 100-to-40 product benefit");
  assert.ok(!detail.textContent.includes("ลดได้สูงสุด 60 คำ"), "the old fixed-word claim must not appear");
  assert.ok((art.textContent + (art.getAttribute("aria-label") || "")).includes("%"), "the reward artwork must show a percent sign");
  assert.ok(detail.querySelector(".qa-sparks-reward-detail-primary:disabled"), "buy stays disabled unless wallet and session are verified");
  await act(async () => detail.querySelector(".qa-sparks-reward-detail-close").dispatchEvent(new MouseEvent("click", {bubbles:true})));
  assert.equal(document.querySelector(".qa-sparks-reward-detail-modal"), null, "detail modal closes without any purchase");
  assert.ok(!main.textContent.includes("ยังไม่มีประวัติการได้รับหรือใช้ Sparks"),"History empty state must not appear on Overview");
  for (const mockupOnly of ["หมายเหตุการใช้งาน", "Setup in progress", "History ready", "No rewards yet", "จะกำหนดภายหลัง", "เตรียมโครงสร้างไว้แล้ว"]) {
    assert.ok(!main.textContent.includes(mockupOnly), "mockup-only status must not appear: " + mockupOnly);
  }
  assert.ok(!main.querySelector(".qa-sparks-notes"), "remove mockup-only explanatory box");
  assert.ok(!main.textContent.includes("QA Learning"),"no QA Learning added against user's request");
  assert.equal(main.querySelectorAll('[role="tab"]').length,6);
  assert.ok(!main.querySelector('#qa-sparks-tab-transfer'),"transfer is no longer a separate tab");
  // Presence is already verified on initial Overview render above. Avoid testing it twice after unrelated modal interactions.
  assert.ok(!main.querySelector(".qa-sparks-overview-transfer"),"no large Overview form");
  assert.ok(main.querySelector('#qa-sparks-tab-games')?.textContent.includes("Mini Games"));
  assert.ok(!main.textContent.includes("Sparks Admin"), "ordinary users must not see admin management");
  assert.ok(!main.querySelector(".qa-sparks-reward-detail-primary"), "purchase action must be inside the detail modal only");

  const click=async (selector) => {
    const el=main.querySelector(selector);
    assert.ok(el,"missing tab "+selector);
    await act(async()=>el.dispatchEvent(new MouseEvent("click",{bubbles:true})));
  };
  await click("#qa-sparks-tab-quests");
  assert.ok(main.querySelector("#qa-sparks-panel-quests"),"Quest Center has its own tab");
  assert.equal(main.querySelectorAll('[data-quest-item="daily-checkin"]').length,1);
  await click("#qa-sparks-tab-rewards");
  assert.equal(main.querySelector("#qa-sparks-tab-rewards")?.getAttribute("aria-selected"),"true");
  assert.ok(main.querySelector("#qa-sparks-panel-rewards"),"reward tab changes content");
  await click("#qa-sparks-tab-items");
  assert.ok(main.querySelector("#qa-sparks-panel-items"),"My Items tab exists");
  const itemStatusTabs=[...main.querySelectorAll(".qa-sparks-items-tabs button")];
  assert.deepEqual(itemStatusTabs.map(el=>el.textContent),
    ["พร้อมใช้งาน","กำลังดำเนินการ","ประวัติ Item"],"My Items separates usable, in-progress and history");
  assert.equal(main.querySelector(".qa-sparks-inventory-grid").dataset.itemShelf,"available");
  await act(async()=>itemStatusTabs[1].dispatchEvent(new MouseEvent("click",{bubbles:true})));
  assert.equal(main.querySelector(".qa-sparks-inventory-grid").dataset.itemShelf,"processing");
  await act(async()=>itemStatusTabs[2].dispatchEvent(new MouseEvent("click",{bubbles:true})));
  assert.equal(main.querySelector(".qa-sparks-inventory-grid").dataset.itemShelf,"history");
  assert.ok(main.querySelector(".qa-sparks-items-toolbar button"),"member can refresh status manually");
  assert.equal(main.querySelectorAll(".qa-sparks-owned-typing-item").length,0,"do not render unowned Typing Relief as a long card");
  assert.equal(main.querySelectorAll('[data-owned-item]').length,0,"do not fabricate inventory items");
  await click("#qa-sparks-tab-games");
  const gameGallery=main.querySelector(".qa-games-gallery");
  assert.ok(gameGallery,"Mini Games must open to image gallery instead of opening a lobby");
  assert.equal(main.querySelectorAll("[data-sparks-game-card]").length,4,"Matching, Angel Number, 15-Puzzle and Crab Color Memory are available while Snakes remains unpublished");
  assert.ok(main.querySelector('[data-sparks-game-card="angel"] svg'),"Angel Number illustrated game is available directly from Mini Games");
  assert.equal(main.querySelector('[data-sparks-game-card="snakes"]'),null,"Snakes art/card is fully hidden");
  const fruitCover=main.querySelector('[data-sparks-game-card="fruit"]');
  assert.ok(fruitCover?.querySelector("svg"),"Fruit Match illustrated game remains available");
  assert.equal(main.querySelector(".qa-sparks-wallet-strip"),null,"wallet summary must not appear on Games");
  assert.equal(main.querySelector("[data-sparks-snakes]"),null,"Snakes must not mount");
  assert.ok(main.querySelector('[data-sparks-game-card="crab"] img'),"Crab game must retain approved illustrated cover");
  assert.equal(main.querySelector('[data-sparks-game-card="crab"] .cg-name').textContent,"ปูน้อยระบายสี");
  assert.equal(main.querySelector('[data-sparks-game-card="crab"] .cg-name-en').textContent,"(Poonoi Color Memory)");
  const puzzleCover=main.querySelector('[data-sparks-game-card="fifteen"]');
  assert.ok(puzzleCover,"15-Puzzle must be discoverable in Mini Games");
  await click('[data-sparks-game-card="fifteen"]');
  assert.ok(main.querySelector(".fifteen-board"),"15-Puzzle board must mount");
  assert.equal(main.querySelectorAll(".fifteen-tile").length,15,"15-Puzzle contains exactly 15 numbered tiles");
  assert.equal(main.querySelectorAll(".fifteen-blank").length,1,"15-Puzzle has one empty slot");
  assert.equal(main.querySelectorAll(".fifteen-tile:not(:disabled)").length,0,"15-Puzzle must charge 1 Spark on server before enabling board moves");
  await click('[data-sparks-back-to-games="true"]');
  await click('[data-sparks-game-card="fruit"]');
  assert.ok(main.querySelector('[data-sparks-back-to-games="true"]'),"Fruit Match retains back control");
  await click('[data-sparks-back-to-games="true"]');
  assert.equal(main.querySelector('[data-sparks-game-card="snakes"]'),null,"Snakes remains hidden on return");
  await click("#qa-sparks-tab-history");
  assert.ok(main.querySelector("#qa-sparks-panel-history"),"history tab changes content");
  assert.ok(main.querySelector("#qa-sparks-panel-history .qa-sparks-history-wrap"),"dedicated History renders its original component");
  assert.ok(main.textContent.includes("ยังไม่มีประวัติการได้รับหรือใช้ Sparks"),"empty History state remains accessible in History tab");
  await click("#qa-sparks-tab-overview");
  assert.ok(main.querySelector("#qa-sparks-panel-overview"),"overview tab returns");

  console.log("PASS QA Sparks: 112px RPG mini item grid, only image/name/price upfront, detail popups and no unowned Typing Relief");
} finally {
  await act(async()=>root.unmount());
  dom.window.close();
  globalThis.Date=RealDate;
  await rm(folder,{recursive:true,force:true});
}

