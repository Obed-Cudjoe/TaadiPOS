import { useSyncExternalStore } from "react";
import { db, getDeviceId, getMeta, setMeta } from "../db/db";
import { supabase } from "./supabase";
import { APP_BUILD } from "./version";

/**
 * DEVICE LIMIT per plan (Starter 1 · Standard 2 · Supermarket 5 + extra devices bought at GH₵50/month).
 * Every phone / tablet / laptop signed in with the shop login takes a slot. The SERVER decides
 * (device_checkin in migration 0008), so the limit can't be changed from a shop's device.
 *
 *  - A device checks in when it signs in, then every 10 minutes while online.
 *  - The last answer is kept on the device, so a blocked device stays blocked offline,
 *    and an allowed device keeps selling offline.
 *  - A blocked device still UPLOADS its waiting sales: no sale is ever lost.
 */

export interface DeviceRow { install_id: string; code: string | null; label: string; first_seen: string; last_seen: string; me: boolean }
export interface DeviceStatus {
  ok: boolean;
  /** full = all slots in use · removed = the owner / TaadiPOS removed this device */
  reason: "full" | "removed" | null;
  limit: number;
  removals_left: number;
  devices: DeviceRow[];
  at: string;
}

let status: DeviceStatus | null = null;
let loaded = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export async function loadDeviceStatus() {
  status = await getMeta<DeviceStatus | null>("deviceStatus", null);
  loaded = true;
  emit();
}
export function useDeviceStatus(): DeviceStatus | null {
  if (!loaded) void loadDeviceStatus();
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => status);
}

/** A long random id for this install (the 2-letter till code can repeat between devices). */
export async function getInstallId(): Promise<string> {
  let id = await getMeta<string | null>("installId", null);
  if (!id) { id = crypto.randomUUID(); await setMeta("installId", id); }
  return id;
}

/** "Android phone · Chrome", "Windows computer · Edge", or the name the owner gave it. */
export async function deviceLabel(): Promise<string> {
  const custom = await getMeta<string>("deviceName", "");
  if (custom.trim()) return custom.trim().slice(0, 60);
  return autoLabel();
}
export function autoLabel(): string {
  const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
  const model = ua.match(/Android [\d.]+; ([^;)]+)\)/)?.[1]?.trim();
  const os = /Android/i.test(ua) ? (/Mobile/i.test(ua) ? "Android phone" : "Android tablet")
    : /iPhone/i.test(ua) ? "iPhone" : /iPad/i.test(ua) ? "iPad"
    : /CrOS/.test(ua) ? "Chromebook" : /Windows/i.test(ua) ? "Windows computer" : /Mac OS X/i.test(ua) ? "Mac" : /Linux/i.test(ua) ? "Linux computer" : "Device";
  const br = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Firefox\//.test(ua) ? "Firefox"
    : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";
  return [os + (model && model.length > 2 ? ` (${model.slice(0, 20)})` : ""), br].filter(Boolean).join(" · ");
}

let lastCheck = 0;
let checking: Promise<DeviceStatus | null> | null = null;

/** Ask the server for this device's slot. Network trouble keeps the last answer. */
export async function checkDevice(force = false): Promise<DeviceStatus | null> {
  if (!supabase) return null;
  if ((await getMeta<string>("mode", "demo")) !== "cloud") return null;
  if (!loaded) await loadDeviceStatus();
  // Allowed devices re-check every 10 min; blocked ones on every sync, so they open as soon as a slot frees up
  if (!force && status?.ok && Date.now() - lastCheck < 10 * 60_000) return status;
  if (checking) return checking;
  checking = (async () => {
    try {
      const { data, error } = await supabase!.rpc("device_checkin", { p_install: await getInstallId(), p_code: await getDeviceId(), p_label: await deviceLabel(), p_version: APP_BUILD });
      if (error) {
        // Server not updated yet (migration 0008 missing) → never block anyone
        if (/device_checkin|does not exist|schema cache/i.test(error.message)) await save({ ok: true, reason: null, limit: 0, removals_left: 3, devices: [], at: new Date().toISOString() });
        return status;
      }
      lastCheck = Date.now();
      const d = data as Omit<DeviceStatus, "at">;
      await save({ ok: !!d.ok, reason: d.reason ?? null, limit: Number(d.limit), removals_left: Number(d.removals_left ?? 0), devices: d.devices ?? [], at: new Date().toISOString() });
      return status;
    } catch { return status; } finally { checking = null; }
  })();
  return checking;
}

async function save(s: DeviceStatus) {
  status = s;
  await setMeta("deviceStatus", s);
  emit();
}

/** Owner removes another device (lost phone, old laptop). The server allows 3 per 30 days. */
export async function removeDevice(installId: string) {
  if (!supabase) throw new Error("Needs the cloud");
  const { error } = await supabase.rpc("remove_device", { p_install: installId });
  if (error) throw new Error(error.message);
  return checkDevice(true);
}

/** Signing out (online) gives this device's slot back. Never waits more than 3 s. */
export async function leaveDevice() {
  try {
    if (supabase && navigator.onLine) {
      const id = await getInstallId();
      await Promise.race([supabase.rpc("device_leave", { p_install: id }), new Promise((r) => setTimeout(r, 3000))]);
    }
  } catch { /* offline: the slot frees itself after 30 days, or the owner removes it */ }
  status = null;
  lastCheck = 0;
  await db.meta.delete("deviceStatus");
  emit();
}
