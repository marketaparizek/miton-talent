import React, { useState, useRef, useEffect } from "react";
import LOGO from "./logo.js";

/*
 * Miton talent chat widget.
 *
 * Self-contained: no Tailwind, no external CSS. All styling is inline plus one
 * small scoped <style> block, so the widget can be dropped into any page without
 * clashing with the host site's styles.
 *
 * Layout: an "LLM window", not a messenger. The empty state shows the Miton mark,
 * a big headline and a centered composer with starter suggestions (like Claude).
 * Once the conversation starts, assistant replies render as plain text with the
 * Miton logo, user messages as soft right-aligned bubbles, composer docked below.
 *
 * Props:
 *   backendUrl  - base URL of the FastAPI backend (default http://localhost:8000)
 *   defaultLang - "cs" or "en"
 *   height      - CSS height of the widget (e.g. "600px" or "100%")
 *
 * NOTE: PRIVACY_URL and the legal entity in the consent text still need to be
 * confirmed before go-live (legal review recommended).
 */

const ACCENT = "#E32726";
const INK = "#16181D";
const MUTED = "#6E7178";
const CARD = "#FFFFFF";
const BUBBLE_U = "#FDECEC"; // candidate bubble (soft red tint)
const CHIP_BG = "#FDECEC";
const FIELD_BG = "#F7F6F5"; // composer surface

// Starter-chip colours straight from the Miton brand palette (green, orange, yellow).
// Four chips cycle through the three colours; dark text on all of them.
const STARTER_TINTS = ["#B4DABF", "#EB5E09", "#FFD300"];
const SEND_BG = "#33363B"; // dark grey send button
const EMBED_TOP_PAD = 48;  // root paddingTop, added to the height reported to the parent
const HAIRLINE = "rgba(22,24,29,0.06)";
const COMPOSER_BORDER = "rgba(22,24,29,0.1)";
const CARD_BORDER = "rgba(22,24,29,0.1)";
const INPUT_BORDER = "rgba(22,24,29,0.12)";
const DASH_BORDER = "rgba(22,24,29,0.18)";
const DOT_SEP = "#C9C6C6";

// No privacy policy page exists on miton.cz yet (checked July 2026). Once legal
// publishes one, put its URL here and the link renders again automatically.
const PRIVACY_URL = "";

const MAX_CV_MB = 8;

const T = {
  cs: {
    heroTitle: "Hledáme chytré lidi.",
    heroSub: "Zvažuješ práci ve startupu? Napiš, co by tě bavilo dělat nebo jaká role tě láká.",
    starters: ["Chci být founder", "Hledám práci ve startupu", "Zajímá mě práce v Mitonu", "Jen si mapuju možnosti"],
    labels: { area: "Oblast", level: "Úroveň", workMode: "Forma", status: "Stav" },
    placeholder: "Napiš, jakou roli hledáš…",
    contactTitle: "Nech nám na sebe kontakt",
    name: "Jméno a příjmení",
    email: "E-mail",
    linkedin: "LinkedIn",
    notePlaceholder: "Chceš dodat něco dalšího?",
    cvLabel: "Životopis (nepovinné)",
    cvTooBig: `Soubor je moc velký (max ${MAX_CV_MB} MB).`,
    cvWrongType: "Pošli prosím životopis jako PDF nebo DOCX.",
    // Must match the server's wording for this id (backend/talent/consent.py).
    consentId: "chat-2025-cs",
    consent: "Souhlasím se zpracováním osobních údajů za účelem oslovení s pracovní nabídkou.",
    privacy: "Zásady zpracování.",
    submit: "Odeslat",
    errFields: "Vyplň prosím e-mail a potvrď souhlas.",
    errEmail: "Zkontroluj prosím e-mail, na tenhle se ti neozveme.",
    errConn: "Spojení se serverem se nepovedlo. Zkus to prosím poslat znovu.",
    thanksTitle: "Díky, máme to!",
    thanks: "Rozhodíme sítě napříč naším portfoliem, jestli je něco, co by ti mohlo sedět, a spojíme se s tebou e-mailem. Kdyby cokoliv, napiš naší kolegyni Markétě Pařízek na marketa.parizek@miton.cz.",
  },
  en: {
    heroTitle: "Scouting bright minds.",
    heroSub: "Considering a startup job? Tell us what you would enjoy doing or what role you are drawn to.",
    starters: ["I want to be a founder", "I'm looking for a startup job", "I'm interested in working at Miton", "Just mapping my options"],
    labels: { area: "Area", level: "Level", workMode: "Work", status: "Status" },
    placeholder: "Tell us what role you're looking for…",
    contactTitle: "Leave us your contact",
    name: "Full name",
    email: "Email",
    linkedin: "LinkedIn",
    notePlaceholder: "Anything else you'd like to add?",
    cvLabel: "CV (optional)",
    cvTooBig: `File is too large (max ${MAX_CV_MB} MB).`,
    cvWrongType: "Please send your CV as a PDF or DOCX.",
    consentId: "chat-2025-en",
    consent: "I agree to the processing of my personal data so that I can be contacted about job opportunities.",
    privacy: "Privacy notice.",
    submit: "Submit",
    errFields: "Please fill in your email and confirm consent.",
    errEmail: "Please check your email, we can't reach you at this one.",
    errConn: "Couldn't reach the server. Please send it again.",
    thanksTitle: "Thanks, we've got it!",
    thanks: "We'll cast the net across our portfolio to see if there is something that could fit you, and we'll get in touch by email. If you need anything, write to our colleague Markéta Pařízek at marketa.parizek@miton.cz.",
  },
};

// Loose on purpose: catches a surname typed into the email field.
const EMAIL_RE = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;.]{2,}$/;

function asText(v) {
  if (Array.isArray(v)) return v.join(", ");
  return v || "";
}

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error("read failed"));
    reader.readAsDataURL(file);
  });
}

export default function MitonTalentChat({
  backendUrl = "http://localhost:8000",
  defaultLang = "cs",
  height = "600px",
}) {
  const initialLang = defaultLang === "en" ? "en" : "cs";
  const [lang, setLang] = useState(initialLang);
  const [messages, setMessages] = useState([]);
  // The server keeps the conversation; this is its id (empty until the first reply).
  const [conversationId, setConversationId] = useState("");
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [profile, setProfile] = useState({ area: "", level: "", workMode: "", status: "" });
  const [summary, setSummary] = useState("");
  const [stage, setStage] = useState("exploring");
  const [contact, setContact] = useState({ name: "", email: "", linkedin: "", note: "" });
  const [cvFile, setCvFile] = useState(null); // { name, type, data }
  const [consent, setConsent] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const t = T[lang];
  const scrollRef = useRef(null);
  const fileRef = useRef(null);
  const taRef = useRef(null);
  const rootRef = useRef(null);

  const hero = messages.length === 0 && !submitted;

  // Auto-resize embed (?resize=1): the card keeps its natural height and is
  // measured; an outer wrapper animates to that height. Sequencing matters: the
  // parent is notified FIRST, then our wrapper animates (270ms vs the parent's
  // 250ms), so the iframe is never shorter than the content and nothing clips.
  // ResizeObserver watches the card (natural height), never the animated wrapper,
  // which would feed back into itself.
  const cardRef = useRef(null);
  const lastHeight = useRef(0);
  const [animHeight, setAnimHeight] = useState(null);
  const autoResize = height === "auto";
  const reportHeight = () => {
    if (typeof window === "undefined" || window.parent === window) return;
    const el = cardRef.current;
    if (!el) return;
    const h = Math.ceil(el.getBoundingClientRect().height);
    if (Math.abs(h - lastHeight.current) > 1) {
      lastHeight.current = h;
      // 1) tell the parent the target height (card + top padding)
      window.parent.postMessage({ type: "miton-talent-height", height: h + EMBED_TOP_PAD }, "*");
      // 2) then animate our own wrapper towards it
      if (autoResize) setAnimHeight(h);
    }
  };
  // After every render commit: catches all growth driven by state (messages,
  // loading, form, thanks). ResizeObserver + window resize cover the rest
  // (font loading, viewport changes).
  useEffect(() => {
    reportHeight();
  });
  useEffect(() => {
    if (typeof window === "undefined" || window.parent === window) return;
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(reportHeight) : null;
    if (ro && cardRef.current) ro.observe(cardRef.current);
    window.addEventListener("resize", reportHeight);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener("resize", reportHeight);
    };
  }, []);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, loading, stage, submitted]);

  // Auto-grow the composer textarea up to its max height while typing,
  // and shrink it back when the input is cleared after sending.
  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = Math.min(ta.scrollHeight, 120) + "px";
  }, [input, hero]);

  function switchLang(next) {
    if (next === lang) return;
    setLang(next);
    setMessages([]);
    setConversationId("");
    setProfile({ area: "", level: "", workMode: "", status: "" });
    setSummary("");
    setStage("exploring");
    setContact({ name: "", email: "", linkedin: "", note: "" });
    setCvFile(null);
    setConsent(false);
    setSubmitted(false);
    setInput("");
    setError("");
  }

  async function send(textOverride) {
    const text = (textOverride != null ? textOverride : input).trim();
    if (!text || loading) return;
    const next = [...messages, { role: "user", content: text }];
    setMessages(next);
    setInput("");
    setLoading(true);
    setError("");

    try {
      const res = await fetch(`${backendUrl}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversation_id: conversationId, message: text, lang }),
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      if (data.conversation_id) setConversationId(data.conversation_id);

      setMessages((m) => [...m, { role: "assistant", content: data.reply || "..." }]);

      const p = data.profile || {};
      setProfile((prev) => ({
        area: asText(p.area) || prev.area,
        level: asText(p.level) || prev.level,
        workMode: asText(p.workMode) || prev.workMode,
        status: asText(p.status) || prev.status,
      }));

      if (typeof data.summary === "string" && data.summary.trim()) setSummary(data.summary);

      if (data.stage === "collect_contact") setStage("collect_contact");
    } catch {
      setMessages((m) => m.slice(0, -1));
      setInput(text);
      setError(t.errConn);
    }
    setLoading(false);
  }

  function onKey(e) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  }

  async function pickFile(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    if (!/\.(pdf|docx)$/i.test(file.name)) {
      setError(t.cvWrongType);
      e.target.value = "";
      return;
    }
    if (file.size > MAX_CV_MB * 1024 * 1024) {
      setError(t.cvTooBig);
      e.target.value = "";
      return;
    }
    setError("");
    try {
      const data = await readFileAsBase64(file);
      setCvFile({ name: file.name, type: file.type || "application/octet-stream", data });
    } catch {
      setError(t.errConn);
    }
  }

  async function submitContact() {
    if (!contact.email.trim() || !consent) {
      setError(t.errFields);
      return;
    }
    const email = contact.email.trim();
    if (!EMAIL_RE.test(email)) {
      setError(t.errEmail);
      return;
    }
    setError("");
    try {
      await fetch(`${backendUrl}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lang,
          profile,
          summary,
          contact: { ...contact, email },
          consent,
          consent_id: t.consentId,
          conversation_id: conversationId,
          cv: cvFile,
        }),
      });
    } catch {
      // even if saving fails, we still thank the visitor; the server keeps a backup
    }
    setSubmitted(true);
  }

  const profileRows = [
    { key: "area", label: t.labels.area, value: profile.area },
    { key: "level", label: t.labels.level, value: profile.level },
    { key: "workMode", label: t.labels.workMode, value: profile.workMode },
    { key: "status", label: t.labels.status, value: profile.status },
  ].filter((r) => r.value);

  const collectingContact = stage === "collect_contact" && !submitted;
  const showChips = profileRows.length > 0 && !collectingContact && !submitted && !hero;

  const S = styles;
  const canSend = !loading && input.trim().length > 0;

  const composer = (
    <div style={S.composerPill}>
      <textarea
        ref={taRef}
        className="mtc-ta"
        rows={hero ? 2 : 1}
        value={input}
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={onKey}
        placeholder={t.placeholder}
        style={S.textarea}
        autoFocus={hero}
      />
      <button
        onClick={() => send()}
        disabled={!canSend}
        style={{ ...S.sendBtn, opacity: canSend ? 1 : 0.4, cursor: canSend ? "pointer" : "default" }}
        aria-label="Send"
      >
        <ArrowUp />
      </button>
    </div>
  );

  const card = (
    <div ref={cardRef} style={autoResize ? { ...S.card, maxHeight: 700 } : S.card}>
        {/* Top bar: profile chips left, language toggle right */}
        <div style={{ ...S.topbar, borderBottom: hero ? "none" : `1px solid ${HAIRLINE}` }}>
          <div style={S.chips}>
            {showChips &&
              profileRows.map((r) => (
                <span key={r.key} style={S.chip}>
                  <span style={S.chipLabel}>{r.label}:&nbsp;</span>
                  <span style={S.chipValue}>{r.value}</span>
                </span>
              ))}
          </div>
          <div style={S.langWrap}>
            <button onClick={() => switchLang("cs")} style={{ ...S.langBtn, ...(lang === "cs" ? S.langActive : S.langIdle) }}>CS</button>
            <span style={S.langDot}>·</span>
            <button onClick={() => switchLang("en")} style={{ ...S.langBtn, ...(lang === "en" ? S.langActive : S.langIdle) }}>EN</button>
          </div>
        </div>

        {/* Hero: centered logo, headline, composer, starter chips */}
        {hero && (
          <div style={S.hero}>
            <div style={S.heroTitle}>{t.heroTitle}</div>
            <p style={S.heroSub}>{t.heroSub}</p>
            <div style={S.heroComposer}>{composer}</div>
            <div style={S.starters}>
              {t.starters.map((s, i) => (
                <button key={s} style={{ ...S.starter, background: STARTER_TINTS[i % STARTER_TINTS.length] }} onClick={() => send(s)}>{s}</button>
              ))}
            </div>
            {error && <p style={S.error}>{error}</p>}
          </div>
        )}

        {/* Conversation */}
        {!hero && (
          <div ref={scrollRef} className="mtc-scroll" style={submitted ? S.scrollCenter : S.scroll}>
            {submitted ? (
              <div style={S.thanksWrap}>
                <div style={S.checkCircle}><CheckBig /></div>
                <div style={S.thanksTitle}>{t.thanksTitle}</div>
                <div style={S.thanksText}>{t.thanks}</div>
              </div>
            ) : (
              <>
                {messages.map((m, i) =>
                  m.role === "user" ? (
                    <div key={i} style={S.rowRight}>
                      <div style={S.bubbleUser}>{m.content}</div>
                    </div>
                  ) : (
                    <div key={i} style={S.rowAssistant}>
                      <img src={LOGO} alt="" width={26} height={26} style={S.avatar} />
                      <div style={S.assistantText}>{m.content}</div>
                    </div>
                  )
                )}

                {loading && (
                  <div style={S.rowAssistant}>
                    <img src={LOGO} alt="" width={26} height={26} style={S.avatar} />
                    <div style={S.typing}>
                      <span className="mtc-dot" style={{ ...S.dot, animationDelay: "0s" }} />
                      <span className="mtc-dot" style={{ ...S.dot, animationDelay: ".2s" }} />
                      <span className="mtc-dot" style={{ ...S.dot, animationDelay: ".4s" }} />
                    </div>
                  </div>
                )}

                {collectingContact && (
                  <div style={S.formCard}>
                    <div style={S.formTitle}>{t.contactTitle}</div>
                    <Field label={t.name} value={contact.name} onChange={(v) => setContact({ ...contact, name: v })} placeholder={t.name} />
                    <Field label={t.email} value={contact.email} onChange={(v) => setContact({ ...contact, email: v })} placeholder={t.email} type="email" />
                    <Field label={t.linkedin} value={contact.linkedin} onChange={(v) => setContact({ ...contact, linkedin: v })} placeholder={t.linkedin} />
                    <Field label={t.notePlaceholder} value={contact.note} onChange={(v) => setContact({ ...contact, note: v })} placeholder={t.notePlaceholder} />

                    <button onClick={() => fileRef.current && fileRef.current.click()} style={S.cvBox}>
                      <UploadIcon />
                      <span>{cvFile ? cvFile.name : t.cvLabel}</span>
                    </button>
                    <input ref={fileRef} type="file" accept=".pdf,.docx" style={{ display: "none" }} onChange={pickFile} />

                    <div style={S.consentRow} onClick={() => setConsent(!consent)}>
                      <div style={S.checkbox}>{consent && <CheckSmall />}</div>
                      <div style={S.consentText}>
                        {t.consent}
                        {PRIVACY_URL && (
                          <>
                            {" "}
                            <a href={PRIVACY_URL} target="_blank" rel="noopener noreferrer" className="mtc-a" onClick={(e) => e.stopPropagation()}>{t.privacy}</a>
                          </>
                        )}
                      </div>
                    </div>

                    <button onClick={submitContact} style={S.submitBtn}>{t.submit}</button>
                  </div>
                )}

                {error && <p style={S.error}>{error}</p>}
              </>
            )}
          </div>
        )}

        {/* Docked composer (conversation mode only) */}
        {!hero && !submitted && <div style={S.composerWrap}>{composer}</div>}
    </div>
  );

  return (
    <div ref={rootRef} style={{ ...S.root, height }}>
      <style>{CSS}</style>
      {autoResize ? (
        // Animated wrapper: its height follows the card with a slightly longer
        // transition than the parent iframe (270ms vs 250ms), same easing curve,
        // so the reveal is smooth and the iframe never clips the content.
        <div
          style={{
            width: "100%",
            maxWidth: 1040,
            borderRadius: 22,
            overflow: "hidden",
            height: animHeight == null ? "auto" : animHeight,
            transition: "height 270ms cubic-bezier(0.4, 0, 0.2, 1)",
          }}
        >
          {card}
        </div>
      ) : (
        card
      )}
    </div>
  );
}

function Field({ label, value, onChange, placeholder, type = "text" }) {
  return (
    <input
      type={type}
      className="mtc-in"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      aria-label={label}
      style={styles.input}
    />
  );
}

function ArrowUp() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
      <path d="M12 19V5M12 5l-6 6M12 5l6 6" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function UploadIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" style={{ flex: "none" }}>
      <path d="M12 16V4M12 4l-4 4M12 4l4 4M5 20h14" stroke={MUTED} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function CheckSmall() {
  return (
    <svg width="10" height="10" viewBox="0 0 24 24" fill="none">
      <path d="M5 12l5 5L20 6" stroke={ACCENT} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function CheckBig() {
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none">
      <path d="M5 12l5 5L20 6" stroke={ACCENT} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const styles = {
  root: {
    width: "100%",
    // DegularDisplay = the miton.cz brand font; the embed page provides it via
    // @font-face, and in the native-embed variant it inherits from the site itself.
    fontFamily: "'DegularDisplay', 'Inter', system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
    color: INK,
    display: "flex",
    alignItems: "flex-start",  // sit a bit above vertical center
    justifyContent: "center",
    paddingTop: 48,
    boxSizing: "border-box",
  },
  card: {
    width: "100%",
    maxWidth: 1040,
    maxHeight: "100%",
    // Gray panel: light-medium gray with enough presence to read as a panel while
    // keeping dark text legible. The composer inside is white; the panel sits on the
    // host page's white area, kept compact so it always fits within the page section.
    background: "#E7E5E3",
    borderRadius: 22,
    overflow: "hidden",
    display: "flex",
    flexDirection: "column",
  },

  topbar: {
    padding: "12px 18px",
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    minHeight: 22,
  },
  langWrap: { display: "flex", alignItems: "center", gap: 10, fontSize: 13, fontWeight: 600, flex: "none" },
  langBtn: { padding: 0, background: "transparent", border: "none", cursor: "pointer", fontSize: 13, fontWeight: 600, fontFamily: "inherit" },
  langActive: { color: ACCENT },
  langIdle: { color: MUTED, fontWeight: 500 },
  langDot: { color: DOT_SEP },
  chips: { display: "flex", flexWrap: "wrap", gap: 8, minHeight: 1 },
  chip: { display: "inline-flex", fontSize: 12, background: CHIP_BG, padding: "5px 11px", borderRadius: 999 },
  chipLabel: { color: ACCENT, opacity: 0.62 },
  chipValue: { color: ACCENT, fontWeight: 600 },

  // hero (empty state)
  hero: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    textAlign: "center",
    padding: "30px 26px 26px",
    gap: 0,
  },
  heroLogo: { display: "block", marginBottom: 20 },
  heroTitle: { fontSize: 31, fontWeight: 600, letterSpacing: "-0.02em", lineHeight: 1.2 },
  heroSub: { color: MUTED, fontSize: 16, lineHeight: 1.55, maxWidth: 440, margin: "12px 0 26px" },
  heroComposer: { width: "100%", maxWidth: 880 },
  starters: { display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 8, marginTop: 16 },
  starter: {
    fontSize: 14.5,
    fontWeight: 500,
    color: INK,
    border: "none",
    borderRadius: 999,
    padding: "8px 15px",
    cursor: "pointer",
    fontFamily: "inherit",
  },

  // conversation
  scroll: { flex: 1, overflowY: "auto", padding: "20px 22px", display: "flex", flexDirection: "column", gap: 18, maxWidth: 720, width: "100%", margin: "0 auto", boxSizing: "border-box" },
  scrollCenter: { flex: 1, overflowY: "auto", padding: "22px", display: "flex", flexDirection: "column" },
  rowAssistant: { display: "flex", justifyContent: "flex-start", alignItems: "flex-start", gap: 10 },
  rowRight: { display: "flex", justifyContent: "flex-end" },
  avatar: { flex: "0 0 auto", display: "block", marginTop: 1 },
  assistantText: { fontSize: 15.5, lineHeight: 1.6, whiteSpace: "pre-wrap", color: INK, paddingTop: 2 },
  bubbleUser: {
    maxWidth: "78%", padding: "10px 14px", borderRadius: 16, borderBottomRightRadius: 6,
    background: BUBBLE_U, color: INK, fontSize: 15, lineHeight: 1.5, whiteSpace: "pre-wrap",
  },
  typing: { padding: "8px 2px", display: "flex", gap: 5, alignItems: "center" },
  dot: { width: 7, height: 7, borderRadius: "50%", background: MUTED, display: "inline-block" },

  // contact card
  formCard: { background: "#fff", border: `1px solid ${CARD_BORDER}`, borderRadius: 14, padding: 16, display: "flex", flexDirection: "column", gap: 11 },
  formTitle: { fontSize: 14, fontWeight: 600 },
  input: { width: "100%", boxSizing: "border-box", fontSize: 14, padding: "10px 12px", borderRadius: 12, border: `1px solid ${INPUT_BORDER}`, outline: "none", fontFamily: "inherit", color: INK, background: "#fff" },
  cvBox: { display: "flex", alignItems: "center", gap: 8, width: "100%", boxSizing: "border-box", border: `1px dashed ${DASH_BORDER}`, borderRadius: 12, padding: "9px 12px", color: MUTED, fontSize: 13, background: "transparent", cursor: "pointer", fontFamily: "inherit", textAlign: "left" },
  consentRow: { display: "flex", alignItems: "flex-start", gap: 9, cursor: "pointer" },
  checkbox: { width: 16, height: 16, border: `1.5px solid ${ACCENT}`, borderRadius: 4, flex: "none", marginTop: 1, display: "flex", alignItems: "center", justifyContent: "center", background: "#fff" },
  consentText: { fontSize: 11, color: MUTED, lineHeight: 1.4 },
  submitBtn: { width: "100%", background: ACCENT, color: "#fff", borderRadius: 12, padding: 11, textAlign: "center", fontSize: 14, fontWeight: 500, border: "none", cursor: "pointer", fontFamily: "inherit" },

  // thank you
  thanksWrap: { flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center", gap: 16, padding: "24px 8px" },
  checkCircle: { width: 52, height: 52, borderRadius: "50%", background: BUBBLE_U, display: "flex", alignItems: "center", justifyContent: "center" },
  thanksTitle: { fontSize: 18, fontWeight: 600 },
  thanksText: { fontSize: 14, color: MUTED, lineHeight: 1.55, maxWidth: 360 },

  error: { fontSize: 12, color: ACCENT, margin: "10px 0 0" },

  // composer
  composerWrap: { padding: "14px 18px 18px", maxWidth: 720, width: "100%", margin: "0 auto", boxSizing: "border-box" },
  composerPill: {
    display: "flex",
    alignItems: "flex-end",
    gap: 10,
    background: CARD, // white composer on the gray panel (inverted, Claude-style)
    border: `1px solid ${COMPOSER_BORDER}`,
    borderRadius: 18,
    padding: "12px 12px 12px 16px",
    boxShadow: "0 2px 10px -6px rgba(22,24,29,0.12)",
  },
  textarea: {
    flex: 1, resize: "none", fontSize: 15.5, lineHeight: 1.5, border: "none", background: "transparent",
    outline: "none", maxHeight: 120, fontFamily: "inherit", color: INK, padding: 0, margin: 0,
  },
  sendBtn: {
    flex: "0 0 auto", width: 34, height: 34, borderRadius: "50%", background: SEND_BG, border: "none",
    display: "flex", alignItems: "center", justifyContent: "center",
  },
};

const CSS = `
.mtc-scroll::-webkit-scrollbar { width: 8px; }
.mtc-scroll::-webkit-scrollbar-thumb { background: rgba(0,0,0,0.12); border-radius: 8px; }
.mtc-ta::placeholder, .mtc-in::placeholder { color: #9A9DA2; }
.mtc-in:focus { border-color: rgba(22,24,29,0.28); }
.mtc-a { color: ${ACCENT}; text-decoration: underline; }
@keyframes mtBlink { 0%, 60%, 100% { opacity: .25; transform: translateY(0); } 30% { opacity: .9; transform: translateY(-2px); } }
.mtc-dot { animation: mtBlink 1.4s infinite; }
@media (prefers-reduced-motion: reduce) { .mtc-dot { animation: none; opacity: .55; } }
`;
