import React, { useLayoutEffect, useRef } from "react";
import type { MaintenanceControlState } from "./maintenanceControlStore";
import "./maintenanceNotice.css";

type NoticeProps = {
  control: Pick<MaintenanceControlState, "severity" | "reasonName" | "title" | "message">;
  reopening?: { at: string; label: string; remaining: string };
  onDismiss: () => void;
};

export default function ActiveMaintenanceNotice({ control, reopening, onDismiss }: NoticeProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = dialog.current!;
    if (typeof node.showModal === "function") node.showModal();
    else node.setAttribute("open", "");
    return () => node.close?.();
  }, []);

  return (
    <dialog
      ref={dialog}
      data-qa-service-notice=""
      data-severity={control.severity}
      aria-labelledby="qa-service-heading"
      aria-describedby="qa-service-details"
      onCancel={(event) => { event.preventDefault(); onDismiss(); }}
      lang="th"
    >
      <div className="qa-service-page">
        <header>
          <div className="qa-service-brand">
            <svg viewBox="0 0 40 40" width="40" height="40" aria-hidden="true">
              <rect width="40" height="40" rx="12" fill="#3359db" />
              <g fill="white">
                <rect x="9" y="9" width="9" height="9" rx="2" />
                <rect x="9" y="22" width="9" height="9" rx="2" />
                <rect x="22" y="9" width="9" height="9" rx="2" opacity=".65" />
              </g>
              <path d="m21 26 4 4 7-8" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            QA Dashboard
          </div>
          <button type="button" onClick={onDismiss}>ปิดประกาศ <span aria-hidden="true">×</span></button>
        </header>
        <section>
          <svg className="qa-service-pause" viewBox="0 0 180 148" aria-hidden="true">
            <circle cx="90" cy="74" r="73" fill="currentColor" opacity=".07" />
            <circle cx="90" cy="74" r="62" fill="currentColor" opacity=".08" />
            <circle cx="90" cy="74" r="49" fill="currentColor" stroke="white" strokeWidth="5" />
            <g fill="white">
              <rect x="73" y="53" width="12" height="42" rx="4" />
              <rect x="95" y="53" width="12" height="42" rx="4" />
            </g>
            <path d="M25 17v14m-7-7h14m123 90v14m-7-7h14" stroke="currentColor" opacity=".6" strokeWidth="3.5" strokeLinecap="round" />
            <circle cx="155" cy="32" r="6" fill="#f6b43c" />
            <circle cx="19" cy="106" r="4" fill="#f6b43c" />
          </svg>
          <h1 id="qa-service-heading" lang="en">OUT OF <span>SERVICE</span></h1>
          <div id="qa-service-details">
            <h2>{control.title || "ปิดให้บริการชั่วคราว"}</h2>
            {control.reasonName && control.reasonName !== control.title && <p>{control.reasonName}</p>}
            {control.message && <p>{control.message}</p>}
          </div>
          {reopening && (
            <div className="qa-service-reopen">
              เปิดอีกครั้ง <time dateTime={reopening.at}>{reopening.label}</time>
              <div>{reopening.remaining}</div>
            </div>
          )}
        </section>
        <footer>
          <p>ผู้ดูแลที่ได้รับสิทธิ์กด “ปิดประกาศ” เพื่อเข้าสู่ระบบ</p>
          <button type="button" onClick={() => window.location.reload()}>ตรวจสอบสถานะอีกครั้ง</button>
        </footer>
      </div>
    </dialog>
  );
}
