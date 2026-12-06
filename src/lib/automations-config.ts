import "server-only";
import { readConfig, writeConfig } from "./config";

/** The one source of truth for Stop all / Pause per department (Automations page, Team page and n8n read these). */
export function isAllPaused(): boolean {
  return readConfig().automationsPaused === true;
}

export function pausedDepartments(): string[] {
  return readConfig().automationPausedDepartments ?? [];
}

export function isDepartmentPaused(department: string): boolean {
  return isAllPaused() || pausedDepartments().includes(department);
}

export function setAllPausedConfig(paused: boolean) {
  writeConfig({ automationsPaused: paused });
}

export function setDepartmentPausedConfig(department: string, paused: boolean) {
  const cur = pausedDepartments().filter((d) => d !== department);
  writeConfig({ automationPausedDepartments: paused ? [...cur, department] : cur });
}
