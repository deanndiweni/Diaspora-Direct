import React, { useState } from "react";
import { supabase } from "./supabaseClient";
import { referralCodeFromName } from "./booking/referrals";

const C = {
  teal: "#4E6E49",
  marigold: "#D9B965",
  sand: "#F6F1E8",
  charcoal: "#26301F",
  charcoalSoft: "#6B7264",
  line: "#E3DCC9",
  alert: "#B33A3A",
};

export default function AuthScreen({ onAuthed, initialMode, onBack }) {
  const [mode, setMode] = useState(initialMode === "signup" ? "signup" : "login");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [loading, setLoading] = useState(false);

  const inputStyle = {
    width: "100%", padding: "12px 14px", borderRadius: 10, border: "1px solid " + C.line,
    fontFamily: "'Work Sans', sans-serif", fontSize: 14, marginBottom: 12, boxSizing: "border-box",
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setInfo("");
    setLoading(true);
    try {
      if (mode === "signup") {
        if (!agreed) {
          throw new Error("Please tick the box to agree to the Terms and Conditions and Privacy Policy.");
        }
        const { data, error: signUpError } = await supabase.auth.signUp({ email, password });
        if (signUpError) throw signUpError;
        const user = data.user;
        if (user) {
          let profileError = null;
          for (let attempt = 0; attempt < 4; attempt += 1) {
            const code = referralCodeFromName(fullName);
            const withCode = await supabase.from("profiles").insert({
              // Everyone who signs up here is a client. Agents are added by the admin.
              id: user.id, full_name: fullName, email, phone, role: "client", referral_code: code,
            });
            profileError = withCode.error;
            if (!profileError) break;
            const msg = profileError.message || "";
            if (/referral_code/i.test(msg) && /duplicate|unique/i.test(msg)) continue;
            if (/referral_code|schema cache|column/i.test(msg)) {
              const plain = await supabase.from("profiles").insert({
                id: user.id, full_name: fullName, email, phone, role: "client",
              });
              profileError = plain.error;
            }
            break;
          }
          if (profileError) throw profileError;
        }
        if (data.session) {
          await onAuthed();
        } else {
          setInfo("Check your email to confirm your account, then log in.");
          setMode("login");
        }
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
        if (signInError) throw signInError;
        await onAuthed();
      }
    } catch (err) {
      setError(err.message || "Something went wrong");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ height: "100%", overflowY: "auto", overscrollBehavior: "none", boxSizing: "border-box", background: C.sand, display: "flex", justifyContent: "center", alignItems: "center", fontFamily: "'Work Sans', sans-serif", padding: 16 }}>
      <form onSubmit={handleSubmit} style={{ width: "100%", maxWidth: 380, padding: 28, background: "#fff", borderRadius: 16, boxShadow: "0 10px 30px rgba(20,20,10,0.12)", boxSizing: "border-box" }}>
        {onBack && (
          <button type="button" onClick={onBack} style={{ background: "none", border: "none", color: C.teal, fontFamily: "'Work Sans', sans-serif", fontSize: 12.5, fontWeight: 600, cursor: "pointer", padding: 0, marginBottom: 14 }}>
            {"←"} Back to browsing
          </button>
        )}
        <div style={{ fontFamily: "'Spectral', serif", fontSize: 22, fontWeight: 700, color: C.charcoal, marginBottom: 4 }}>
          Diaspora Direct
        </div>
        <div style={{ fontFamily: "'Spectral', serif", fontSize: 15, fontWeight: 600, color: C.teal, marginBottom: 6 }}>
          On-the-Ground Help You Can Trust
        </div>
        <div style={{ fontSize: 13, color: C.charcoalSoft, marginBottom: 20 }}>
          {mode === "login" ? "Log in to your account" : "Create your account"}
        </div>

        {mode === "signup" && (
          <input style={inputStyle} placeholder="Full name" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
        )}
        <input style={inputStyle} type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        {mode === "signup" && (
          <input style={inputStyle} type="tel" placeholder="Mobile number (optional)" value={phone} onChange={(e) => setPhone(e.target.value)} />
        )}
        {mode === "signup" && (
          <div style={{ fontSize: 11.5, color: C.charcoalSoft, marginTop: -6, marginBottom: 12, lineHeight: 1.4 }}>
            Optional. Only the Diaspora Direct team sees it, so we can reach you about your requests. You can change it later in your profile.
          </div>
        )}
        <input style={inputStyle} type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} />

        {mode === "signup" && (
          <div style={{ fontSize: 11.5, color: C.charcoalSoft, marginBottom: 14, lineHeight: 1.4 }}>
            Working as a Diaspora Direct agent? You do not need to sign up. We set up your login and send it to you.
          </div>
        )}

        {error && <div style={{ color: C.alert, fontSize: 13, marginBottom: 12 }}>{error}</div>}
        {info && <div style={{ color: C.teal, fontSize: 13, marginBottom: 12 }}>{info}</div>}

        {mode === "signup" ? (
          <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 12.5, color: C.charcoalSoft, marginBottom: 14, lineHeight: 1.5, cursor: "pointer" }}>
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} style={{ marginTop: 2, width: 16, height: 16, flex: "none" }} />
            <span>I agree to the <a href="/terms.html" target="_blank" rel="noopener noreferrer" style={{ color: C.teal, fontWeight: 600 }}>Terms &amp; Conditions</a> and <a href="/privacy.html" target="_blank" rel="noopener noreferrer" style={{ color: C.teal, fontWeight: 600 }}>Privacy Policy</a>.</span>
          </label>
        ) : (
          <div style={{ fontSize: 12, color: C.charcoalSoft, marginBottom: 14, lineHeight: 1.5, display: "flex", justifyContent: "space-between" }}>
            <a href="/terms.html" target="_blank" rel="noopener noreferrer" style={{ color: C.teal, fontWeight: 600 }}>Terms &amp; Conditions</a>
            <a href="/privacy.html" target="_blank" rel="noopener noreferrer" style={{ color: C.teal, fontWeight: 600 }}>Privacy Policy</a>
          </div>
        )}
        <button type="submit" disabled={loading || (mode === "signup" && !agreed)} style={{
          width: "100%", padding: "12px 0", borderRadius: 10, border: "none", background: C.marigold,
          color: "#3A2A00", fontWeight: 700, fontSize: 14, cursor: (loading || (mode === "signup" && !agreed)) ? "not-allowed" : "pointer",
          opacity: (mode === "signup" && !agreed) ? 0.6 : 1, marginBottom: 14,
        }}>
          {loading ? "Please wait..." : mode === "login" ? "Log in" : "Sign up"}
        </button>

        <div style={{ textAlign: "center", fontSize: 13, color: C.charcoalSoft }}>
          {mode === "login" ? (
            <span>New here? <span style={{ color: C.teal, fontWeight: 600, cursor: "pointer" }} onClick={() => { setMode("signup"); setError(""); setInfo(""); }}>Create an account</span></span>
          ) : (
            <span>Already have an account? <span style={{ color: C.teal, fontWeight: 600, cursor: "pointer" }} onClick={() => { setMode("login"); setError(""); setInfo(""); }}>Log in</span></span>
          )}
        </div>
      </form>
    </div>
  );
}
