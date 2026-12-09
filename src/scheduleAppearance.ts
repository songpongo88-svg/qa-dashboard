import type { ShiftScheduleEntry } from "./scheduleStore";

export type ScheduleColors = { fill?: string; font?: string };
const hex = (value?: string) => /^#[0-9a-f]{6}$/i.test(value || "") ? value!.toUpperCase() : undefined;

/** Source colors are per-cell, not inferred from a particular start time. */
export function scheduleColors(entry: ShiftScheduleEntry, mode: string, changed = false, otExtra = false): ScheduleColors {
  const defaults: ScheduleColors = otExtra ? {fill:"#E0F2FE",font:"#082F49"}
    : changed ? {fill:"#FED7AA",font:"#7C2D12"}
    : mode === "WFH" ? {fill:"#FFC7CE",font:"#9C0006"}
    : mode === "Office" || mode === "Workspace" ? {fill:"#FFFFFF",font:"#000000"}
    : entry.status === "OFF" ? {fill:"#C6EFCE",font:"#006100"}
    : ["BL","AL","SL","PL","LW"].includes(entry.status) ? {fill:"#FFFF00",font:"#FF0000"}
    : entry.status === "AB" ? {fill:"#FF0000",font:"#FFFFFF"}
    : {fill:"#FFFFFF",font:"#000000"};
  // A saved manual change should use its new category; unchanged cells keep
  // their original bright green, pale green, pink, blue, yellow, etc.
  if (entry.manualShift || entry.workModeOverride || entry.manualOtEdited || entry.manualNoteText) return defaults;
  return {fill:hex(entry.sourceFill) || defaults.fill,font:hex(entry.sourceFontColor) || defaults.font};
}
