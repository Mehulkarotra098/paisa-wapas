import { useCallback, useEffect, useRef, useState } from "react";
import { formatINR } from "../../../shared/money";
import { paymentAnnouncement, type SpeechLang } from "../../../shared/words";
import { safeStorage } from "../lib/hooks";
import { useI18n } from "../lib/i18n";
import { Icon } from "./ui";

/*
 * Soundbox: the counter speaker that says each payment out loud, like the boxes on kirana counters.
 * Speech uses the browser's Web Speech API (on the device, no network, no key) in Hindi, English or Marathi.
 * It only speaks after someone on this page turns the sound on (a click, as browsers require); the on/off
 * and the language are remembered per browser; the words are always shown as a caption in that language.
 * Back-to-back payments queue and play one after another; a manual replay cuts in and clears the queue.
 */
const KEY_ON = "pw-sound";
const KEY_LANG = "pw-sound-lang";
const SPOKEN = "pw-sound-spoken";
const LANGS: { v: SpeechLang; label: string; bcp: string }[] = [
  { v: "hi", label: "हिंदी", bcp: "hi-IN" },
  { v: "en", label: "English", bcp: "en-IN" },
  { v: "mr", label: "मराठी", bcp: "mr-IN" },
];

const canSpeak = () =>
  typeof window !== "undefined" &&
  "speechSynthesis" in window &&
  typeof window.SpeechSynthesisUtterance !== "undefined";

type VoiceNote = null | "mrViaHi" | "noHindi" | "noVoices";
/** hi-IN / mr-IN / en-IN voice; Marathi falls back to a Hindi voice reading the same Devanagari text. */
export function pickVoice(
  lang: SpeechLang,
  voices: SpeechSynthesisVoice[],
): { voice: SpeechSynthesisVoice | null; bcp: string; note: VoiceNote } {
  const by = (p: string) =>
    voices.find((v) => v.lang?.toLowerCase().replace("_", "-").startsWith(p));
  if (!voices.length)
    return {
      voice: null,
      bcp: LANGS.find((l) => l.v === lang)!.bcp,
      note: "noVoices",
    };
  if (lang === "en")
    return { voice: by("en-in") ?? by("en") ?? null, bcp: "en-IN", note: null };
  if (lang === "mr") {
    const mr = by("mr");
    if (mr) return { voice: mr, bcp: "mr-IN", note: null };
    const hi = by("hi");
    return hi
      ? { voice: hi, bcp: "hi-IN", note: "mrViaHi" }
      : { voice: null, bcp: "mr-IN", note: "noHindi" };
  }
  const hi = by("hi");
  return hi
    ? { voice: hi, bcp: "hi-IN", note: null }
    : { voice: null, bcp: "hi-IN", note: "noHindi" };
}

function spokenBefore(id: string) {
  try {
    return (sessionStorage.getItem(SPOKEN) ?? "").split(",").includes(id);
  } catch {
    return false;
  }
}
function markSpoken(id: string) {
  try {
    const list = (sessionStorage.getItem(SPOKEN) ?? "")
      .split(",")
      .filter(Boolean)
      .slice(-30);
    sessionStorage.setItem(SPOKEN, [...list, id].join(","));
  } catch {
    /* storage unavailable: worst case a payment may be spoken again after a reload */
  }
}

export function Soundbox({
  amountPaise,
  eventId,
  ready = true,
  compact = false,
  sample = false,
  quiet = false,
}: {
  /** the latest confirmed payment; null while nothing has arrived */
  amountPaise: number | null;
  /** unique per payment (e.g. the receipt id): each one is announced at most once */
  eventId: string | null;
  /** false while payments are still loading, so an old payment is not mistaken for a new one */
  ready?: boolean;
  compact?: boolean;
  /** shows a "play a sample" button (landing page) */
  sample?: boolean;
  /** caption only, never speaks (e.g. the merchant screen inside the stage, where the stage's speaker talks) */
  quiet?: boolean;
}) {
  const { t } = useI18n();
  const store = safeStorage();
  const supported = canSpeak();
  const [on, setOn] = useState(() => store.get(KEY_ON) === "on");
  const [lang, setLang] = useState<SpeechLang>(() => {
    const v = store.get(KEY_LANG);
    return v === "en" || v === "mr" ? v : "hi";
  });
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() =>
    supported ? speechSynthesis.getVoices() : [],
  );
  const [speaking, setSpeaking] = useState(false);
  const queue = useRef<number[]>([]);
  const busy = useRef(false);
  const baseline = useRef<string | null | undefined>(undefined);
  const langRef = useRef(lang);
  langRef.current = lang;
  const voicesRef = useRef(voices);
  voicesRef.current = voices;

  // voices arrive asynchronously in Chrome/Edge/Android
  useEffect(() => {
    if (!supported) return;
    const load = () => setVoices(speechSynthesis.getVoices());
    load();
    const prev = speechSynthesis.onvoiceschanged;
    speechSynthesis.onvoiceschanged = load;
    const retry = window.setTimeout(load, 700);
    return () => {
      speechSynthesis.onvoiceschanged = prev;
      window.clearTimeout(retry);
    };
  }, [supported]);

  const playNext = useCallback(() => {
    const next = queue.current.shift();
    if (next === undefined) {
      busy.current = false;
      setSpeaking(false);
      return;
    }
    busy.current = true;
    setSpeaking(true);
    const l = langRef.current;
    const pick = pickVoice(l, voicesRef.current);
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      window.setTimeout(playNext, 150);
    };
    if (!supported) {
      window.setTimeout(finish, 1800); // still show the pulse and caption
      return;
    }
    try {
      const u = new SpeechSynthesisUtterance(paymentAnnouncement(next, l));
      u.lang = pick.bcp;
      if (pick.voice) u.voice = pick.voice;
      u.rate = l === "en" ? 0.98 : 0.92;
      u.onend = finish;
      u.onerror = finish;
      speechSynthesis.speak(u);
      window.setTimeout(finish, 9000); // some engines never fire onend
    } catch {
      finish();
    }
  }, [supported]);

  const enqueue = useCallback(
    (paise: number, interrupt = false) => {
      if (interrupt) {
        queue.current = [];
        if (supported) speechSynthesis.cancel();
        busy.current = false;
      }
      queue.current.push(paise);
      if (!busy.current) playNext();
    },
    [playNext, supported],
  );

  // announce each new payment once; whatever was already there when the page opened stays quiet
  useEffect(() => {
    if (!ready) return;
    if (baseline.current === undefined) {
      baseline.current = eventId;
      if (eventId) markSpoken(eventId);
      return;
    }
    if (
      !eventId ||
      amountPaise === null ||
      eventId === baseline.current ||
      spokenBefore(eventId)
    )
      return;
    markSpoken(eventId);
    if (on && !quiet) enqueue(amountPaise);
    else {
      setSpeaking(true);
      window.setTimeout(() => setSpeaking(false), 2400);
    }
  }, [ready, eventId, amountPaise, on, enqueue, quiet]);

  const toggle = () => {
    const next = !on;
    setOn(next);
    store.set(KEY_ON, next ? "on" : "off");
    if (next && amountPaise !== null) enqueue(amountPaise, true); // the click unlocks speech in the browser
    if (!next) {
      queue.current = [];
      if (supported) speechSynthesis.cancel();
      busy.current = false;
      setSpeaking(false);
    }
  };
  const choose = (v: SpeechLang) => {
    setLang(v);
    langRef.current = v;
    store.set(KEY_LANG, v);
    if (on && amountPaise !== null) enqueue(amountPaise, true);
  };

  const pick = pickVoice(lang, voices);
  const caption =
    amountPaise === null
      ? t("sound.idle")
      : lang === "hi"
        ? t("sound.lineHi", { amount: formatINR(amountPaise) })
        : lang === "mr"
          ? t("sound.lineMr", { amount: formatINR(amountPaise) })
          : t("sound.lineEn", { amount: formatINR(amountPaise) });
  const note = !supported
    ? t("sound.unsupported")
    : on && pick.note === "mrViaHi"
      ? t("sound.mrViaHi")
      : on && pick.note === "noHindi"
        ? t("sound.noHindi")
        : null;

  return (
    <div
      className={`soundbox ${compact ? "soundbox-compact" : ""} ${speaking ? "is-speaking" : ""}`}
      data-lang={lang}
    >
      <div className="soundbox-main">
        <span className="soundbox-device" aria-hidden="true">
          <span className="soundbox-ring" />
          <span className="soundbox-grille" />
          <span className="soundbox-led" />
        </span>
        <div className="soundbox-text">
          <span className="soundbox-label">
            <Icon name="speaker" size={14} /> {t("sound.label")}
          </span>
          <p
            className="soundbox-caption"
            aria-live="polite"
            lang={lang === "en" ? "en-IN" : lang === "mr" ? "mr" : "hi-Latn"}
          >
            {caption}
          </p>
        </div>
      </div>
      {quiet ? (
        <p className="soundbox-note">{t("sound.fromStage")}</p>
      ) : (
        <div className="soundbox-controls">
          <div className="seg" role="group" aria-label={t("sound.langAria")}>
            {LANGS.map((l) => (
              <button
                key={l.v}
                type="button"
                aria-pressed={lang === l.v}
                onClick={() => choose(l.v)}
                lang={l.v === "en" ? "en" : l.v}
              >
                {l.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className={`btn btn-sm soundbox-toggle ${on ? "is-on" : ""}`}
            aria-pressed={on}
            onClick={toggle}
          >
            <Icon name={on ? "speaker" : "pause"} size={16} />
            {on ? t("sound.on") : t("sound.turnOn")}
          </button>
          {sample && amountPaise !== null && (
            <button
              type="button"
              className="btn btn-quiet btn-sm"
              onClick={() => (on ? enqueue(amountPaise, true) : toggle())}
            >
              {t("sound.sample")}
            </button>
          )}
        </div>
      )}
      {!quiet && note && <p className="soundbox-note">{note}</p>}
    </div>
  );
}
