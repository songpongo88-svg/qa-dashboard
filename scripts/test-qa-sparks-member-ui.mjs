import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import React, { act } from "react";
import { JSDOM } from "jsdom";

await mkdir(resolve("node_modules/.cache"), { recursive: true });
const work = await mkdtemp(resolve("node_modules/.cache/annual-member-ui-"));
const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", {
  url: "https://qa-dashboard.test/?tab=qa-sparks", pretendToBeVisual: true,
});
for (const key of ["window", "document", "HTMLElement", "MutationObserver", "Event", "MouseEvent"]) globalThis[key] = dom.window[key];
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const currentYear = Number(new Intl.DateTimeFormat("en-US", { year: "numeric", timeZone: "Asia/Bangkok" }).format(new Date()));
const baseWallet = {
  balance: 200, rewardOrders: 0, typingReliefOwned: 0,
  firstLogin: {cardId:"apple",cardName:"Apple Spark",amount:200,claimedAt:"2026-11-09T01:00:00Z"},
  history: [], memberYear: currentYear, memberYearEarned: 200,
};
globalThis.__memberTestWallet = { ...baseWallet };
globalThis.__memberTestReads = 0;
const { createRoot } = await import("react-dom/client");
const root = createRoot(document.querySelector("#root"));
try {
  const compiled = resolve(work, "QASparksMember.mjs");
  await build({
    entryPoints: ["src/QASparks.tsx"], outfile: compiled,
    bundle: true, platform: "node", format: "esm", packages: "external",
    loader: { ".css": "empty" }, logLevel: "silent",
    plugins: [{
      name: "mock-qa-sparks-wallet",
      setup(builder) {
        builder.onResolve({ filter: /^\.\/qaSparksStore$/ }, (args) => ({
          path: args.path, namespace: "member-wallet-mock",
        }));
        builder.onLoad({ filter: /.*/, namespace: "member-wallet-mock" }, () => ({
          loader: "js",
          contents: `
            export const EMPTY_SPARKS_ACCOUNT = { balance:0, rewardOrders:0, typingReliefOwned:0, history:[], firstLogin:null, memberYear:2026, memberYearEarned:0 };
            export const sparksAccountKey = (v) => encodeURIComponent(String(v).toLowerCase());
            export const FRUIT_CARDS = [{id:"apple",name:"Apple Spark"}];
            export const SPARK_JOURNEY_ROUTES = [];
            export const isWelcomeQuestOpen = () => false;
            export async function claimSparkJourneySparks() { throw Error("Not used in Member Level fixture"); }
            export const randomPrizeValues = () => [100];
            export async function claimFirstLoginSparks() { throw Error("Member Level fixture already claimed first login"); }
            export function invalidateSparksAccount() {}
            export async function getSparksAccount() { globalThis.__memberTestReads++; return { ...globalThis.__memberTestWallet }; }
          `,
        }));
      },
    }],
  });
  const { default: QASparks } = await import(pathToFileURL(compiled).href);
  await act(async () => root.render(React.createElement(QASparks, {
    username: "Songpon", displayName: "Songpon Phothong",
  })));
  const main = document.querySelector('[data-qa-sparks="true"]');
  assert.ok(main);
  const memberTitle = () => {
    const card = main.querySelector(".qa-current-card .qa-member-card");
    return card ? `${card.querySelector(".qa-level-mark").textContent} ${card.querySelector("h3").textContent}` : "";
  };
  const openGuide = () => [...main.querySelectorAll("button")].find(button => button.textContent.includes("ดูระดับสมาชิกทั้งหมด"));
  assert.match(memberTitle(), /LV.1 Spark Starter/, "200 Sparks must show Starter, not a dash");
  assert.ok(main.textContent.includes("200 Sparks · สะสมไม่จำกัด"), "annual progress must not impose a cap");
  assert.equal(main.querySelectorAll(".qa-member-card").length, 1, "Overview only shows the current member card");
  assert.ok(main.querySelector('[data-member-emblem="orbit-crest"]'), "the selected Orbit Crest is used on the member card");
  assert.ok(main.querySelector(".qa-holder").textContent.includes("Songpon Phothong"), "the card uses the signed-in user's name");
  assert.ok(main.querySelector(".qa-year").textContent.includes(String(currentYear)));
  assert.equal(main.querySelector(".qa-track")?.getAttribute("aria-valuenow"), "200");
  assert.match(memberTitle(), /Spark Starter/);
  assert.equal(main.querySelector(".qa-member-benefits-inline"),null,"expanded perks must not clutter Overview");
  const openBenefits=main.querySelector(".qa-benefits-open");
  assert.ok(openBenefits);
  await act(async()=>openBenefits.dispatchEvent(new MouseEvent("click",{bubbles:true})));
  const benefitDialog=document.querySelector('[aria-labelledby="qa-member-benefits-title"]');
  assert.ok(benefitDialog);
  assert.ok(benefitDialog.textContent.includes("50 Sparks"));
  assert.equal(benefitDialog.querySelectorAll("[data-benefit-item]").length,4,"default card has four items");
  await act(async()=>benefitDialog.querySelector('[data-benefit-item="birthday"]').dispatchEvent(new MouseEvent("click",{bubbles:true})));
  assert.ok(benefitDialog.querySelector(".qa-perk-detail").textContent.includes("50 Sparks"));
  await act(async()=>benefitDialog.querySelector('[aria-label="ปิดสิทธิพิเศษบัตร"]').dispatchEvent(new MouseEvent("click",{bubbles:true})));
  assert.equal(document.querySelector('[aria-labelledby="qa-member-benefits-title"]'),null);
  assert.equal(main.querySelector(".qa-member-card-trigger"),null,"personal card is no longer a popup trigger");
  await act(async()=>main.querySelector(".qa-current-card .qa-member-card").dispatchEvent(new MouseEvent("click",{bubbles:true})));
  assert.equal(document.querySelector('[aria-labelledby="qa-member-benefits-title"]'),null,"clicking personal card does not open benefits");

  const readsBeforeGuide = globalThis.__memberTestReads;
  await act(async () => openGuide().dispatchEvent(new MouseEvent("click", { bubbles: true })));
  assert.equal(main.querySelectorAll(".qa-member-card").length, 10, "the guide reveals all ten distinct cards on demand");
  assert.equal(main.querySelectorAll('[data-member-emblem="orbit-crest"]').length, 10);
  assert.equal(main.querySelectorAll('[data-member-state="current"]').length, 1);
  assert.equal(main.querySelectorAll(".qa-mcard-showcase-bottom").length,10,"all ten tier cards show generic card type instead of personal details");
  assert.equal(main.querySelectorAll(".qa-gallery-benefits").length,0,"tier perks are hidden until the card is clicked");
  assert.equal(main.querySelectorAll(".qa-gallery-card-button").length,10,"all ten card designs are clickable");
  assert.ok(!main.querySelector("#qa-sparks-member-guide").textContent.includes("Songpon Phothong"),"tier catalog must not expose card owner");
  assert.ok(!main.querySelector("#qa-sparks-member-guide").textContent.includes("DATE OF BIRTH"),"catalog must not copy birth dates");
  assert.ok(!main.querySelector("#qa-sparks-member-guide").textContent.includes("MEMBER CARD NO."),"catalog must not copy real card IDs");
  assert.ok(!main.querySelector("#qa-sparks-member-guide").textContent.includes("ผู้เริ่มต้น"),"no Thai tier names are printed on gallery cards");
  await act(async () => main.querySelectorAll(".qa-gallery-card-button")[0].dispatchEvent(new MouseEvent("click",{bubbles:true})));
  assert.ok(document.querySelector('[aria-labelledby="qa-tier-perks-title"]'),"clicking a tier card opens its perks popup");
  assert.ok(document.querySelector('[aria-labelledby="qa-tier-perks-title"]').textContent.includes("50 Sparks"),"Starter birthday perk is in popup");
  await act(async () => document.querySelector('[aria-label="ปิดสิทธิพิเศษบัตร"]').dispatchEvent(new MouseEvent("click",{bubbles:true})));
  assert.ok(!document.querySelector('[aria-labelledby="qa-tier-perks-title"]'),"popup can be closed");
  await act(async () => main.querySelectorAll(".qa-gallery-card-button")[9].dispatchEvent(new MouseEvent("click",{bubbles:true})));
  assert.ok(document.querySelector('[aria-labelledby="qa-tier-perks-title"]').textContent.includes("1,000 Sparks"),"top-level benefit is specific to selected tier");
  await act(async () => document.querySelector('[aria-label="ปิดสิทธิพิเศษบัตร"]').dispatchEvent(new MouseEvent("click",{bubbles:true})));
  assert.deepEqual([...main.querySelectorAll(".qa-member-card")].map(card => Number(card.dataset.tier)), [1,2,3,4,5,6,7,8,9,10]);
  assert.equal(globalThis.__memberTestReads, readsBeforeGuide, "opening the guide must not reload the wallet");
  await act(async () => document.activeElement.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  assert.equal(main.querySelectorAll(".qa-member-card").length, 1, "Escape returns to the current card");
  assert.equal(document.activeElement, openGuide(), "focus returns to the guide button");
  assert.equal(globalThis.__memberTestReads, readsBeforeGuide);

  // Spending wallet points does not demote anyone.
  globalThis.__memberTestWallet = { ...baseWallet, balance: 10 };
  await act(async () => window.dispatchEvent(new Event("qa:sparks-updated")));
  assert.match(memberTitle(), /Spark Starter/);
  assert.ok(main.textContent.includes("10") && main.textContent.includes("Sparks"));

  globalThis.__memberTestWallet = { ...baseWallet, balance: 5, memberYearEarned: 50000 };
  await act(async () => window.dispatchEvent(new Event("qa:sparks-updated")));
  assert.match(memberTitle(), /LV.5 Spark Elite/);
  assert.equal(main.querySelector(".qa-track")?.getAttribute("aria-valuenow"), "50000");
  await act(async () => openGuide().dispatchEvent(new MouseEvent("click", { bubbles: true })));
  assert.equal(main.querySelectorAll('[data-member-state="attained"]').length, 4);
  const back = [...main.querySelectorAll("button")].find(button => button.textContent.includes("กลับหน้าสมาชิก"));
  await act(async () => back.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  assert.match(memberTitle(), /LV.5 Spark Elite/);
  globalThis.__memberTestWallet = { ...baseWallet, balance: 10, memberYearEarned: 200170 };
  await act(async () => window.dispatchEvent(new Event("qa:sparks-updated")));
  assert.match(memberTitle(), /LV.8 Spark Champion/);
  assert.ok(main.querySelector(".qa-next-copy").textContent.includes("99,830"), "next-tier gap uses annual earnings, not spendable balance");
  assert.ok(Math.abs(parseFloat(main.querySelector(".qa-track-fill").style.width) - 0.17) < 0.000001, "progress retains fractional accuracy just above a rank boundary");
  globalThis.__memberTestWallet = { ...baseWallet, balance: 700000, memberYearEarned: 700000 };
  await act(async () => window.dispatchEvent(new Event("qa:sparks-updated")));
  assert.match(memberTitle(), /LV.10 Spark Immortal/);
  assert.ok(main.textContent.includes("700,000 Sparks"));
  // Exercise the real membership component with an intentionally delayed special-card API.
  const memberCompiled=resolve(work,"MembershipDirect.mjs");
  await build({entryPoints:["src/SparksMembership.tsx"],outfile:memberCompiled,bundle:true,platform:"node",format:"esm",packages:"external",loader:{".css":"empty"},logLevel:"silent"});
  const {default:MemberJourney}=await import(pathToFileURL(memberCompiled).href);
  const oldFetch=globalThis.fetch, requests=[], pending=[];
  const special={ok:true,active:true,owned:true,monthlyClaimed:false,balance:1000,purchasedAt:"2026-11-25T00:00:00Z",expiresAt:"2027-11-25T00:00:00Z",forfeited:false,birthdayClaimedAt:""};
  const response=data=>({ok:true,status:200,json:async()=>data});
  globalThis.fetch=async (_url,opts)=>{
    const payload=JSON.parse(opts.body);requests.push(payload);
    if(payload.action==="butterbear-state")return new Promise(resolve=>pending.push(data=>resolve(response(data))));
    if(payload.action==="member-card-state")return response({ok:true,cardActive:true,cardNumber:"123456789012"});
    if(payload.action==="butterbear-monthly")return response({...special,monthlyClaimed:true});
    throw Error("Unexpected test request "+payload.action);
  };
  const props={earned:610407,year:2026,displayName:"Test Member",balance:1000,rewardOrders:0,username:"member-flicker-fixture",sessionId:"test-session",birthdayDate:"1989-12-12"};
  try{
    await act(async()=>root.render(React.createElement(MemberJourney,props)));
    assert.equal(document.querySelector(".qa-current-card .qa-member-card"),null,"no Default card while the verified card is unresolved");
    assert.ok(document.querySelector(".qa-card-loading"));
    await act(async()=>pending.shift()(special));
    assert.ok(document.querySelector(".qa-current-card .bb-artwork-card"));
    assert.ok(document.querySelector(".bb-artwork-hd"),"Immortal uses approved high-resolution card artwork");
    assert.ok(document.querySelector(".bb-full-artwork").getAttribute("src").startsWith("data:image/webp;base64,"));
    assert.ok(document.querySelector(".qa-v4-bolt path"));
    assert.equal(document.querySelector(".qa-current-card .qa-member-card"),null);
    const originalArt=document.querySelector(".bb-full-artwork");
    await act(async()=>root.render(React.createElement(MemberJourney,{...props,balance:1020})));
    assert.equal(document.querySelector(".bb-full-artwork"),originalArt,"wallet refresh must preserve artwork element");
    await act(async()=>window.dispatchEvent(new Event("focus")));
    assert.equal(document.querySelector(".bb-full-artwork"),originalArt,"revalidation must not flash Default");
    await act(async()=>pending.shift()(special));
    assert.equal(document.querySelector(".bb-full-artwork"),originalArt);
    // A 423 fallback must not replace a previously verified special card.
    await act(async()=>window.dispatchEvent(new Event("focus")));
    await act(async()=>pending.shift()({ok:false,error:"บัตรพิเศษใช้ฐานข้อมูล Supabase เท่านั้น"}));
    assert.equal(document.querySelector(".bb-full-artwork"),originalArt);
    assert.equal(document.querySelector(".qa-current-card .qa-member-card"),null);
    await act(async()=>root.render(null));
    await act(async()=>root.render(React.createElement(MemberJourney,props)));
    assert.ok(document.querySelector(".bb-full-artwork"),"verified card persists across tab remount");
    assert.equal(document.querySelector(".qa-current-card .qa-member-card"),null);
    await act(async()=>pending.shift()(special));
    await act(async()=>document.querySelector(".qa-benefits-open").dispatchEvent(new MouseEvent("click",{bubbles:true})));
    const dialog=document.querySelector('[aria-labelledby="qa-member-benefits-title"]');
    assert.equal(dialog.querySelectorAll("[data-benefit-item]").length,6);
    assert.match(dialog.textContent,/45 Sparks/);
    assert.match(dialog.textContent,/1,500 Sparks/);
    assert.match(dialog.textContent,/15%/);
    await act(async()=>dialog.querySelector('[data-benefit-item="monthly"]').dispatchEvent(new MouseEvent("click",{bubbles:true})));
    await act(async()=>dialog.querySelector(".qa-perk-action").dispatchEvent(new MouseEvent("click",{bubbles:true})));
    assert.equal(requests.filter(r=>r.action==="butterbear-monthly").length,1);
    assert.equal(dialog.querySelector(".qa-perk-action").disabled,true,"confirmed monthly claim must not be repeated");
    // Revalidate with authoritative already-claimed state.
    while(pending.length)await act(async()=>pending.shift()({...special,monthlyClaimed:true}));
    await act(async()=>dialog.querySelector('[aria-label="ปิดสิทธิพิเศษบัตร"]').dispatchEvent(new MouseEvent("click",{bubbles:true})));
    await act(async()=>root.render(React.createElement(MemberJourney,{...props,key:"different-user",username:"other-fixture"})));
    assert.equal(document.querySelector(".qa-current-card .bb-artwork-card"),null,"cache must never flash another account's card");
    assert.ok(document.querySelector(".qa-card-loading"));
    await act(async()=>pending.shift()({...special,active:false,owned:false}));
    assert.ok(document.querySelector(".qa-current-card .qa-member-card"));
  }finally{globalThis.fetch=oldFetch;}
  console.log("PASS delayed card state, identity isolation, stable refresh artwork, premium six-item popup and monthly claim lock");
  console.log("PASS Member Level UI: one Orbit Crest card, on-demand ten-card guide, no extra reads, keyboard/back navigation, annual progress and no demotion on spending");
} finally {
  await act(async () => root.unmount());
  dom.window.close();
  await rm(work, { recursive: true, force: true });
}
