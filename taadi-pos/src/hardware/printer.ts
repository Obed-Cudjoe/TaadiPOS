/**
 * Receipt printer drivers for cheap AliExpress thermal printers (58mm / 80mm, ESC/POS).
 *
 *  kind       | Best for                                    | Notes
 *  -----------|---------------------------------------------|-------------------------------------------
 *  system     | Windows PC with the printer driver installed | Uses the browser print dialog (most reliable on Windows)
 *  bluetooth  | Android/Chrome + BLE portable printers       | Web Bluetooth. Printer must support BLE (most "MTP/PT-210/Goojprt" do)
 *  usb        | Android tablet via OTG cable, Chromebook     | WebUSB. On Windows needs WinUSB driver (Zadig) – use "system" instead
 *  serial     | Windows/Linux COM port printers, BT-SPP      | Web Serial (Chrome/Edge desktop)
 *  rawbt      | Android + classic-Bluetooth-only printers    | Sends the receipt to the free "RawBT" Android app
 */
import type { Shop } from "../db/db";
import { getMeta, setMeta } from "../db/db";
import { ascii, buildTestPage, colsFor, linesToHtml, type RLine } from "./receipt";

export type PrinterKind = "system" | "bluetooth" | "usb" | "serial" | "rawbt";

export interface PrinterSettings {
  kind: PrinterKind;
  autoPrint: boolean;
  openDrawer: boolean;
  copies: number;
}
export const defaultPrinterSettings: PrinterSettings = { kind: "system", autoPrint: false, openDrawer: false, copies: 1 };
export const getPrinterSettings = () => getMeta<PrinterSettings>("printer", defaultPrinterSettings);
export const savePrinterSettings = (s: PrinterSettings) => setMeta("printer", s);

export const support = {
  bluetooth: typeof navigator !== "undefined" && "bluetooth" in navigator,
  usb: typeof navigator !== "undefined" && "usb" in navigator,
  serial: typeof navigator !== "undefined" && "serial" in navigator,
  android: typeof navigator !== "undefined" && /android/i.test(navigator.userAgent),
};

// ---------------------------------------------------------------- ESC/POS encoder
const ESC = 0x1b, GS = 0x1d;
export function encodeEscPos(lines: RLine[], width: 58 | 80, opts: { drawer?: boolean; cut?: boolean } = {}): Uint8Array {
  const cols = colsFor(width);
  const out: number[] = [ESC, 0x40, ESC, 0x74, 0x00]; // init + code page 437
  const text = (s: string) => { for (const ch of ascii(s)) out.push(ch.charCodeAt(0)); };
  for (const l of lines) {
    if ("hr" in l) { out.push(ESC, 0x61, 0); text((l.char ?? "=").repeat(cols)); out.push(0x0a); continue; }
    if ("feed" in l) { out.push(ESC, 0x64, l.feed); continue; }
    out.push(ESC, 0x61, l.align === "center" ? 1 : l.align === "right" ? 2 : 0);
    out.push(ESC, 0x45, l.bold ? 1 : 0);
    out.push(GS, 0x21, l.big ? 0x11 : 0x00);
    text(l.t);
    out.push(0x0a);
  }
  out.push(GS, 0x21, 0, ESC, 0x45, 0, ESC, 0x61, 0);
  if (opts.cut) out.push(GS, 0x56, 0x42, 0x00); // feed + partial cut (ignored by portable printers)
  if (opts.drawer) out.push(ESC, 0x70, 0x00, 0x19, 0xfa); // kick cash drawer (RJ11 port)
  return new Uint8Array(out);
}

// ---------------------------------------------------------------- connections (kept in memory)
type Conn =
  | { kind: "bluetooth"; device: BluetoothDevice; ch: BluetoothRemoteGATTCharacteristic }
  | { kind: "usb"; device: USBDevice; endpoint: number }
  | { kind: "serial"; port: SerialPort };
let conn: Conn | null = null;
let connListeners: ((name: string | null) => void)[] = [];
export const onPrinterChange = (fn: (name: string | null) => void) => { connListeners.push(fn); return () => { connListeners = connListeners.filter((f) => f !== fn); }; };
const notify = () => connListeners.forEach((f) => f(connectedName()));
export const connectedName = () =>
  !conn ? null : conn.kind === "bluetooth" ? conn.device.name || "Bluetooth printer" : conn.kind === "usb" ? conn.device.productName || "USB printer" : "Serial printer";

const BLE_SERVICES = [
  "000018f0-0000-1000-8000-00805f9b34fb",
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
  "49535343-fe7d-4ae5-8fa9-9fafd205e455",
  "0000ff00-0000-1000-8000-00805f9b34fb",
  "0000fee7-0000-1000-8000-00805f9b34fb",
  "0000ae30-0000-1000-8000-00805f9b34fb",
  "0000ffe0-0000-1000-8000-00805f9b34fb",
];

async function connectBluetooth(): Promise<void> {
  const device = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: BLE_SERVICES });
  const server = await device.gatt!.connect();
  const services = await server.getPrimaryServices();
  for (const s of services) {
    for (const c of await s.getCharacteristics()) {
      if (c.properties.write || c.properties.writeWithoutResponse) {
        conn = { kind: "bluetooth", device, ch: c };
        device.addEventListener("gattserverdisconnected", () => { conn = null; notify(); });
        notify();
        return;
      }
    }
  }
  throw new Error("This Bluetooth device has no printable channel. Is it a BLE printer? Try RawBT instead.");
}

async function connectUsb(): Promise<void> {
  const device = await navigator.usb.requestDevice({ filters: [] });
  await device.open();
  if (device.configuration === null) await device.selectConfiguration(1);
  for (const iface of device.configuration!.interfaces) {
    const alt = iface.alternates[0]!;
    const ep = alt.endpoints.find((e) => e.direction === "out" && e.type === "bulk");
    if (ep) {
      await device.claimInterface(iface.interfaceNumber);
      conn = { kind: "usb", device, endpoint: ep.endpointNumber };
      notify();
      return;
    }
  }
  throw new Error("No printer output found on this USB device.");
}

async function connectSerial(): Promise<void> {
  const port = await navigator.serial.requestPort();
  await port.open({ baudRate: 9600 });
  conn = { kind: "serial", port };
  notify();
}

export async function connectPrinter(kind: PrinterKind) {
  await disconnectPrinter();
  if (kind === "bluetooth") return connectBluetooth();
  if (kind === "usb") return connectUsb();
  if (kind === "serial") return connectSerial();
}

export async function disconnectPrinter() {
  try {
    if (conn?.kind === "bluetooth") conn.device.gatt?.disconnect();
    if (conn?.kind === "usb") await conn.device.close();
    if (conn?.kind === "serial") await conn.port.close();
  } catch { /* ignore */ }
  conn = null;
  notify();
}

async function writeBytes(bytes: Uint8Array) {
  if (!conn) throw new Error("Printer not connected. Go to Settings > Printer and tap Connect.");
  if (conn.kind === "bluetooth") {
    const chunk = 180;
    for (let i = 0; i < bytes.length; i += chunk) {
      const part = bytes.slice(i, i + chunk);
      if (conn.ch.properties.writeWithoutResponse) await conn.ch.writeValueWithoutResponse(part);
      else await conn.ch.writeValueWithResponse(part);
      await new Promise((r) => setTimeout(r, 20)); // cheap printers have tiny buffers
    }
  } else if (conn.kind === "usb") {
    await conn.device.transferOut(conn.endpoint, bytes as Uint8Array<ArrayBuffer>);
  } else {
    const w = conn.port.writable!.getWriter();
    try { await w.write(bytes); } finally { w.releaseLock(); }
  }
}

function printViaBrowser(lines: RLine[], width: 58 | 80) {
  const iframe = document.createElement("iframe");
  iframe.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0";
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument!;
  doc.open(); doc.write(linesToHtml(lines, width)); doc.close();
  setTimeout(() => {
    try { iframe.contentWindow!.focus(); iframe.contentWindow!.print(); } catch { window.print(); }
    setTimeout(() => iframe.remove(), 2000);
  }, 150);
}

function printViaRawBT(bytes: Uint8Array) {
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  window.location.href = "rawbt:base64," + btoa(bin);
}

/** Print any receipt layout using the saved printer settings. */
export async function printLines(lines: RLine[], shop: Shop, opts: { drawer?: boolean } = {}) {
  const s = await getPrinterSettings();
  const width = shop.receipt_width;
  const copies = Math.max(1, Math.min(3, s.copies || 1));
  if (s.kind === "system") { printViaBrowser(lines, width); return; }
  const bytes = encodeEscPos(lines, width, { drawer: opts.drawer ?? s.openDrawer, cut: true });
  if (s.kind === "rawbt") { printViaRawBT(bytes); return; }
  if (!conn) await connectPrinter(s.kind); // needs a tap (user gesture) the first time
  for (let i = 0; i < copies; i++) await writeBytes(bytes);
}

export const printTestPage = (shop: Shop) => printLines(buildTestPage(shop), shop, { drawer: false });
export async function openCashDrawer() {
  if (!conn) throw new Error("Connect a USB/Bluetooth/Serial printer with a drawer port first.");
  await writeBytes(new Uint8Array([ESC, 0x70, 0x00, 0x19, 0xfa]));
}
