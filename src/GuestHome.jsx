import React, { useState, useEffect } from "react";
import { Wallet, ShieldCheck, Camera, MessageCircle } from "lucide-react";
import { Capacitor } from "@capacitor/core";
import { Browser } from "@capacitor/browser";
import {
  C, FONTS, LOGO_B64, SPECIALISTS, SERVICE_FEES, SERVICE_FEE_NOTES, apiUrl, liveServices, fetchLivePrices,
} from "./App.jsx";

// Public, no-account-needed landing screen. Anyone can browse the services,
// pricing, and specialists here without signing up; only starting an actual
// booking (which is inherently tied to a client's account for tracking,
// messaging and payment) asks them to log in or create an account.
//
// Layout note: the outer wrapper is pinned to the viewport (position: fixed,
// inset 0) so the page itself can never pan sideways or bounce, and only the
// inner column scrolls, vertically only. Bottom padding includes the iPhone
// home bar area so the last buttons are always reachable.

const STEPS = [
  { n: "1", label: "Browse", blurb: "Look through the services and pricing below, no account needed." },
  { n: "2", label: "Create an account", blurb: "Only needed when you're ready to book, so we can track your request and keep you updated." },
  { n: "3", label: "We match an agent", blurb: "A vetted local agent, anywhere in Zimbabwe, usually confirms within about 2 hours. For custom jobs we send you a price first." },
  { n: "4", label: "Get updates", blurb: "Track progress in the app and get updates from our team." },
];

function ExternalLink({ href, children, style }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => {
        if (Capacitor.isNativePlatform()) {
          e.preventDefault();
          Browser.open({ url: apiUrl(href) });
        }
      }}
      style={style}
    >
      {children}
    </a>
  );
}

function GuestSectionHead({ children }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
      <span style={{ width: 22, height: 3, borderRadius: 2, background: C.marigold, flexShrink: 0 }} />
      <span style={{ fontFamily: "'Lora', serif", fontSize: 15, fontWeight: 600, color: C.charcoal }}>{children}</span>
    </div>
  );
}

export default function GuestHome({ onRequestAuth }) {
  const [prices, setPrices] = useState(null);
  useEffect(() => { fetchLivePrices().then((m) => { if (m) setPrices(m); }).catch(() => {}); }, []);
  const priceFor = (s) => {
    const live = prices && prices[s.id];
    if (s.quote) return "Get a price";
    const fee = live ? live.fee : SERVICE_FEES[s.id];
    return fee != null ? "£" + Number(fee).toFixed(0) : "";
  };
  const noteFor = (s) => {
    if (!s.quote) return "Service fee in pounds. Any extra costs are agreed with you before the job goes ahead. We cover all of Zimbabwe.";
    const live = prices && prices[s.id];
    return live ? live.note : SERVICE_FEE_NOTES[s.id];
  };
  return (
    <div style={{
      position: "fixed", top: 0, right: 0, bottom: 0, left: 0,
      width: "100%", overflow: "hidden", overscrollBehavior: "none",
      background: "#EAE3D2", fontFamily: "'Work Sans', sans-serif",
      display: "flex", justifyContent: "center",
    }}>
      <style>{FONTS}</style>
      <div style={{
        width: "100%", maxWidth: 480, height: "100%",
        overflowX: "hidden", overflowY: "auto", overscrollBehavior: "none",
        WebkitOverflowScrolling: "touch", touchAction: "pan-y",
        background: C.sand, boxShadow: "0 0 40px rgba(20,20,10,0.12)", boxSizing: "border-box",
      }}>

        {/* header */}
        <div style={{
          background: C.teal,
          padding: "14px 18px",
          paddingTop: "calc(env(safe-area-inset-top, 0px) + 14px)",
          display: "flex", alignItems: "center", justifyContent: "space-between",
          position: "sticky", top: 0, zIndex: 10, boxSizing: "border-box", width: "100%",
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            <div style={{ width: 26, height: 26, borderRadius: "50%", background: "#fff", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", flexShrink: 0 }}>
              <img src={LOGO_B64} alt="" style={{ width: "150%", height: "150%", objectFit: "cover" }} />
            </div>
            <span style={{ color: "#fff", fontFamily: "'Spectral', serif", fontSize: 15, fontWeight: 700, whiteSpace: "nowrap" }}>Diaspora Direct</span>
          </div>
          <button
            onClick={() => onRequestAuth("login")}
            style={{ background: "rgba(255,255,255,0.16)", color: "#fff", border: "none", borderRadius: 8, padding: "7px 12px", fontFamily: "'Work Sans', sans-serif", fontSize: 12.5, fontWeight: 600, cursor: "pointer", flexShrink: 0 }}
          >
            Log in
          </button>
        </div>

        <div style={{
          padding: 16,
          paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 40px)",
          boxSizing: "border-box", width: "100%",
        }}>
          {/* hero */}
          <div style={{
            background: `linear-gradient(135deg, ${C.tealDark}, ${C.teal})`, borderRadius: 16,
            padding: "20px 18px", marginBottom: 20, position: "relative", overflow: "hidden",
          }}>
            <div style={{ position: "absolute", top: -20, right: -20, width: 90, height: 90, borderRadius: "50%", background: "rgba(217,185,101,0.18)", pointerEvents: "none" }} />
            <div style={{ position: "relative", fontFamily: "'Spectral', serif", fontSize: 20, fontWeight: 700, color: "#fff", marginBottom: 6, maxWidth: "min(260px, 100%)" }}>
              On-the-ground help for family back home, you can trust.
            </div>
            <div style={{ position: "relative", fontFamily: "'Work Sans', sans-serif", fontSize: 12.5, color: "rgba(255,255,255,0.85)", marginBottom: 16, maxWidth: "min(260px, 100%)" }}>
              Vetted local agents, all over Zimbabwe, for property checks, welfare visits, errands and more. Fixed price help is a service fee in pounds, and any extra costs are agreed with you before the job goes ahead. Need something not listed? Ask and we will send you a price.
            </div>
            <div style={{ position: "relative", display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10, marginBottom: 4 }}>
              {["documents", "errand", "property"].map((id) => {
                const s = liveServices(prices).find((x) => x.id === id);
                if (!s) return null;
                const short = id === "documents" ? "Documents" : id === "errand" ? "Errands" : "Property";
                return (
                  <button
                    key={id}
                    onClick={() => onRequestAuth("signup")}
                    style={{
                      background: "rgba(255,255,255,0.08)", border: "1.5px solid rgba(217,185,101,0.55)",
                      borderRadius: "50%", aspectRatio: "1 / 1", color: "#fff",
                      display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
                      gap: 3, padding: "10px 6px", cursor: "pointer", fontFamily: "'Poppins', sans-serif",
                    }}
                  >
                    <s.icon size={26} color={C.marigold} />
                    <span style={{ fontSize: 13.5, fontWeight: 600, lineHeight: 1.1 }}>{short}</span>
                    <span style={{ fontSize: 11, color: "#BCD6C4", fontWeight: 600 }}>{priceFor(s)}</span>
                  </button>
                );
              })}
            </div>
            <div style={{ position: "relative", marginTop: 14, fontFamily: "'Poppins', sans-serif", fontSize: 12, color: "#BCD6C4", lineHeight: 1.55, textAlign: "center" }}>
              <b style={{ color: "#fff" }}>Documents</b> cover National ID, birth certificates and passports.
            </div>
            <button
              onClick={() => onRequestAuth("signup")}
              style={{
                position: "relative", background: "none", border: "none", color: "#fff",
                fontFamily: "'Work Sans', sans-serif", fontWeight: 600, fontSize: 12.5,
                textDecoration: "underline", cursor: "pointer", marginTop: 12, padding: 0,
              }}
            >
              Create a free account to book
            </button>
          </div>

          {/* reassurance strip, directly under the hero */}
          <div style={{ display: "flex", gap: 8, marginBottom: 4 }}>
            {[
              { icon: ShieldCheck, label: "Trusted local agents" },
              { icon: Camera, label: "Photos & a report, every job" },
              { icon: MessageCircle, label: "WhatsApp support" },
            ].map((t) => (
              <div
                key={t.label}
                style={{
                  flex: 1, background: C.sandCard, border: `1px solid ${C.line}`, borderRadius: 14,
                  padding: "11px 6px 10px", textAlign: "center",
                }}
              >
                <t.icon size={19} color={C.marigold} style={{ margin: "0 auto 5px", display: "block" }} />
                <div style={{ fontFamily: "'Poppins', sans-serif", fontSize: 10.5, fontWeight: 600, lineHeight: 1.3, color: C.charcoal }}>{t.label}</div>
              </div>
            ))}
          </div>

          {/* services + pricing, browsable without an account */}
          <GuestSectionHead>Services &amp; pricing</GuestSectionHead>
          <div style={{ marginBottom: 20 }}>
            {liveServices(prices).map((s) => (
              <div key={s.id} style={{ background: C.sandCard, borderRadius: 14, padding: 14, marginBottom: 10, border: `1px solid ${C.line}`, display: "flex", gap: 12, alignItems: "flex-start", boxSizing: "border-box", width: "100%" }}>
                <s.icon size={20} color={C.teal} style={{ marginTop: 2, flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                    <div style={{ fontFamily: "'Work Sans', sans-serif", fontWeight: 600, fontSize: 13.5, color: C.charcoal, minWidth: 0 }}>{s.label}</div>
                    <div style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 13, color: C.tealDark, fontWeight: 700, whiteSpace: "nowrap", flexShrink: 0 }}>
                      {priceFor(s)}
                    </div>
                  </div>
                  <div style={{ fontFamily: "'Work Sans', sans-serif", fontSize: 11.5, color: C.charcoalSoft, marginTop: 2, lineHeight: 1.4, overflowWrap: "anywhere" }}>{s.blurb}</div>
                  {noteFor(s) && (
                    <div style={{ fontFamily: "'Work Sans', sans-serif", fontSize: 10.5, color: C.charcoalSoft, marginTop: 3, overflowWrap: "anywhere" }}>{noteFor(s)}</div>
                  )}
                </div>
              </div>
            ))}
          </div>

          <GuestSectionHead>In-house specialists</GuestSectionHead>
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 10, marginBottom: 20 }}>
            {SPECIALISTS.map((s) => (
              <div key={s.id} style={{ background: C.sandCard, borderRadius: 14, padding: 14, border: `1px solid ${C.line}`, minWidth: 0, boxSizing: "border-box" }}>
                <s.icon size={18} color={C.tealDark} style={{ marginBottom: 6 }} />
                <div style={{ fontFamily: "'Work Sans', sans-serif", fontWeight: 600, fontSize: 12, color: C.charcoal, marginBottom: 3 }}>{s.label}</div>
                <div style={{ fontFamily: "'Work Sans', sans-serif", fontSize: 10.5, color: C.charcoalSoft, lineHeight: 1.35, overflowWrap: "anywhere" }}>{s.blurb}</div>
              </div>
            ))}
          </div>

          {/* how it works */}
          <GuestSectionHead>How it works</GuestSectionHead>
          <div style={{ marginBottom: 22 }}>
            {STEPS.map((s) => (
              <div key={s.n} style={{ display: "flex", gap: 12, marginBottom: 12, alignItems: "flex-start" }}>
                <div style={{
                  width: 24, height: 24, borderRadius: "50%", background: C.tealLight, color: C.tealDark,
                  display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'IBM Plex Mono', monospace",
                  fontSize: 12, fontWeight: 700, flexShrink: 0,
                }}>{s.n}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontFamily: "'Work Sans', sans-serif", fontWeight: 600, fontSize: 12.5, color: C.charcoal }}>{s.label}</div>
                  <div style={{ fontFamily: "'Work Sans', sans-serif", fontSize: 11.5, color: C.charcoalSoft, lineHeight: 1.4, overflowWrap: "anywhere" }}>{s.blurb}</div>
                </div>
              </div>
            ))}
          </div>

          {/* account CTA */}
          <div style={{ background: C.sandCard, borderRadius: 14, padding: 16, border: `1px solid ${C.line}`, marginBottom: 20, textAlign: "center", boxSizing: "border-box" }}>
            <div style={{ fontFamily: "'Spectral', serif", fontSize: 15, fontWeight: 700, color: C.charcoal, marginBottom: 4 }}>Ready to book?</div>
            <div style={{ fontFamily: "'Work Sans', sans-serif", fontSize: 12, color: C.charcoalSoft, marginBottom: 14 }}>
              Create a free account to request a service, track progress and pay securely in the app.
            </div>
            <button
              onClick={() => onRequestAuth("signup")}
              style={{ width: "100%", boxSizing: "border-box", background: C.marigold, color: "#2C2200", border: "none", borderRadius: 10, padding: "12px 0", fontFamily: "'Work Sans', sans-serif", fontWeight: 700, fontSize: 14, cursor: "pointer", marginBottom: 8, display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}
            >
              <Wallet size={15} /> Create an account
            </button>
            <button
              onClick={() => onRequestAuth("login")}
              style={{ width: "100%", boxSizing: "border-box", background: "transparent", color: C.teal, border: `1px solid ${C.teal}`, borderRadius: 10, padding: "11px 0", fontFamily: "'Work Sans', sans-serif", fontWeight: 600, fontSize: 13.5, cursor: "pointer" }}
            >
              Already have an account? Log in
            </button>
          </div>

          {/* legal, visible without an account too */}
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap", justifyContent: "center", marginBottom: 8 }}>
            <ExternalLink href="/terms.html" style={{ fontFamily: "'Work Sans', sans-serif", fontSize: 12, color: C.teal, fontWeight: 600 }}>Terms of Service</ExternalLink>
            <ExternalLink href="/privacy.html" style={{ fontFamily: "'Work Sans', sans-serif", fontSize: 12, color: C.teal, fontWeight: 600 }}>Privacy Policy</ExternalLink>
            <a href="https://wa.me/447778392915" target="_blank" rel="noopener noreferrer" style={{ fontFamily: "'Work Sans', sans-serif", fontSize: 12, color: C.teal, fontWeight: 600 }}>WhatsApp us</a>
          </div>
        </div>
      </div>
    </div>
  );
}
