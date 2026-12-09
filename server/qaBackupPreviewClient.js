const form = document.querySelector("#backup-filter");
const month = document.querySelector("#backup-month");
const caseId = document.querySelector("#backup-case");
const submit = form.querySelector("button");
const status = document.querySelector("#backup-status");
const results = document.querySelector("#backup-results");
const snapshot = document.querySelector("#snapshot-time");
const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;
const dateFormat = new Intl.DateTimeFormat("th-TH", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Bangkok",
});

function formatDate(value) {
  const timestamp = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(timestamp) ? dateFormat.format(timestamp) : "—";
}

function renderRows(section, rows, cells) {
  const table = document.querySelector(`#${section}-table`);
  const body = document.querySelector(`#${section}-body`);
  const empty = document.querySelector(`#${section}-empty`);
  const fragment = document.createDocumentFragment();
  for (const row of rows) {
    const tr = document.createElement("tr");
    for (const value of cells(row)) {
      const td = document.createElement("td");
      td.textContent = (typeof value === "string" && value) || Number.isFinite(value)
        ? String(value)
        : "—";
      tr.append(td);
    }
    fragment.append(tr);
  }
  body.replaceChildren(fragment);
  table.parentElement.hidden = rows.length === 0;
  empty.hidden = rows.length > 0;
}

async function loadBackup() {
  const selectedMonth = month.value;
  const selectedCase = caseId.value.trim();
  if (selectedMonth && !monthPattern.test(selectedMonth)) {
    status.dataset.state = "error";
    status.textContent = "กรุณาเลือกเดือนที่ต้องการอีกครั้ง";
    return;
  }
  if (selectedCase.length > 160) {
    status.dataset.state = "error";
    status.textContent = "กรุณากรอกรหัสผลประเมินไม่เกิน 160 ตัวอักษร";
    return;
  }

  submit.disabled = true;
  results.hidden = true;
  status.dataset.state = "loading";
  status.textContent = "กำลังโหลดข้อมูลสำรอง…";
  snapshot.textContent = "—";
  snapshot.removeAttribute("datetime");

  try {
    const params = new URLSearchParams();
    if (selectedMonth) params.set("month", selectedMonth);
    if (selectedCase) params.set("case", selectedCase);
    const response = await fetch(`/api/backup${params.size ? `?${params}` : ""}`, {
      cache: "no-store",
      credentials: "same-origin",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error("backup unavailable");
    const data = await response.json();
    if (!data || typeof data.snapshotAt !== "string" || !Number.isFinite(Date.parse(data.snapshotAt)) ||
        !Array.isArray(data.evaluations) || !Array.isArray(data.appeals)) {
      throw new Error("invalid backup data");
    }

    renderRows("evaluations", data.evaluations, (row) => [row.id, row.agent, row.month, row.score, row.status]);
    renderRows("appeals", data.appeals, (row) => [row.id, row.evaluationId, row.status, formatDate(row.at)]);
    snapshot.dateTime = data.snapshotAt;
    snapshot.textContent = `${formatDate(data.snapshotAt)} น. (เวลาไทย)`;
    results.hidden = false;
    status.dataset.state = "ready";
    status.textContent = `แสดงผลประเมิน ${data.evaluations.length} รายการ และเหตุการณ์อุทธรณ์ ${data.appeals.length} รายการ`;
  } catch {
    status.dataset.state = "error";
    status.textContent = "โหลดข้อมูลสำรองไม่สำเร็จ กรุณาลองแสดงข้อมูลอีกครั้ง";
  } finally {
    submit.disabled = false;
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!submit.disabled) void loadBackup();
});
void loadBackup();
