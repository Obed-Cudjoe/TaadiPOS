/**
 * Voice help for the Add-with-camera screen:
 *  · speak()  — reads the instructions out loud (works offline on most phones)
 *  · listen() — "say the name": speech-to-text with a Ghanaian English setting (Chrome / Android; needs internet)
 */
const KEY = "taadi-voice";
export const voiceOn = () => localStorage.getItem(KEY) !== "off";
export const setVoiceOn = (on: boolean) => { localStorage.setItem(KEY, on ? "on" : "off"); if (!on) speechSynthesis?.cancel(); };

let voice: SpeechSynthesisVoice | null | undefined;
function pickVoice() {
  if (voice !== undefined || typeof speechSynthesis === "undefined") return voice ?? null;
  const vs = speechSynthesis.getVoices();
  if (!vs.length) return null;
  voice = vs.find((v) => /en-GH/i.test(v.lang)) ?? vs.find((v) => /en-(NG|GB)/i.test(v.lang)) ?? vs.find((v) => /^en/i.test(v.lang)) ?? null;
  return voice;
}

export function speak(text: string) {
  if (!voiceOn() || typeof speechSynthesis === "undefined") return;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const v = pickVoice();
    if (v) u.voice = v;
    u.lang = v?.lang ?? "en-GB";
    u.rate = 0.9; // a little slower: easier to follow
    speechSynthesis.speak(u);
  } catch { /* no speech on this device */ }
}

type Rec = { lang: string; interimResults: boolean; maxAlternatives: number; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onerror: (e: { error: string }) => void; onend: () => void; start: () => void; stop: () => void };
const RecCtor = () => (window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec }).SpeechRecognition
  ?? (window as unknown as { webkitSpeechRecognition?: new () => Rec }).webkitSpeechRecognition;
export const canListen = () => typeof window !== "undefined" && !!RecCtor();

/** Listens once and resolves with what was said ("" if nothing). */
export function listen(): { done: Promise<string>; stop: () => void } {
  const C = RecCtor();
  if (!C) return { done: Promise.reject(new Error("Speaking is not supported on this browser. Use Chrome.")), stop: () => {} };
  speechSynthesis?.cancel();
  const r = new C();
  r.lang = "en-GH";
  r.interimResults = false;
  r.maxAlternatives = 1;
  let text = "";
  const done = new Promise<string>((resolve, reject) => {
    r.onresult = (e) => { text = Array.from(e.results).map((x) => x[0]?.transcript ?? "").join(" ").trim(); };
    r.onerror = (e) => {
      if (e.error === "no-speech" || e.error === "aborted") return;
      reject(new Error(e.error === "not-allowed" ? "The microphone is blocked. Allow it in the address bar." : e.error === "network" ? "Speaking needs internet." : "Didn't catch that. Try again."));
    };
    r.onend = () => resolve(text);
  });
  r.start();
  return { done, stop: () => r.stop() };
}

/** "milo tin four hundred grams" → "Milo Tin 400g" (light tidy-up of spoken names). */
export function tidySpokenName(s: string): string {
  const t = s.replace(/\b(grams?|gramme?s?)\b/gi, "g").replace(/\b(litres?|liters?)\b/gi, "L").replace(/\b(millilitres?|milliliters?|ml)\b/gi, "ml")
    .replace(/(\d)\s+(g|L|ml|kg)\b/g, "$1$2");
  return t.replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/\b(\d+)(G)\b/g, "$1g").slice(0, 80);
}
