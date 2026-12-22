"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import {
  ArrowRight, Zap, Music, Film, Sparkles, TrendingUp,
  Play, Users, Star, Clock, ChevronRight, Check,
} from "lucide-react";

/* ─── Data ──────────────────────────────────────────────────────────────── */
const FEATURES = [
  {
    icon: Music,
    title: "AI Beat Detection",
    desc: "Detects BPM, beats, chorus, bass drops, and rhythm patterns across any genre — EDM, phonk, anime, cinematic.",
    color: "#8b5cf6",
    shadow: "rgba(139,92,246,0.25)",
  },
  {
    icon: Film,
    title: "Auto Clip Sync",
    desc: "Automatically aligns, trims, and switches your clips exactly on the beat. Flash, blur, zoom transitions — all beat-aware.",
    color: "#ec4899",
    shadow: "rgba(236,72,153,0.25)",
  },
  {
    icon: Zap,
    title: "Velocity Editing",
    desc: "Bass drop slowmos, speed ramps, impact acceleration — all generated automatically from audio intensity.",
    color: "#06b6d4",
    shadow: "rgba(6,182,212,0.25)",
  },
  {
    icon: Sparkles,
    title: "10+ AI Templates",
    desc: "Sigma, Phonk, Anime, Cinematic, Gaming, TikTok Hype, Neon Flash — JSON-driven, fully configurable.",
    color: "#f97316",
    shadow: "rgba(249,115,22,0.25)",
  },
  {
    icon: TrendingUp,
    title: "AI Scene Selection",
    desc: "Auto-picks your best footage using motion detection, face visibility, and frame quality scoring.",
    color: "#22c55e",
    shadow: "rgba(34,197,94,0.25)",
  },
  {
    icon: Play,
    title: "Instant Export",
    desc: "Export 1080×1920 vertical video optimized for TikTok, Reels, and Shorts — with real-time progress tracking.",
    color: "#eab308",
    shadow: "rgba(234,179,8,0.25)",
  },
];

const TEMPLATES = ["Sigma", "Phonk", "Anime", "Velocity", "Cinematic", "Gaming", "TikTok Hype", "Neon Flash", "Sad Edit", "Dark Edit"];

const STATS = [
  { value: "2.4M+", label: "Videos created",  icon: Film  },
  { value: "48K+",  label: "Active creators",  icon: Users },
  { value: "< 90s", label: "Avg. export time", icon: Clock },
  { value: "4.9★",  label: "Template rating",  icon: Star  },
];

const PLANS = [
  {
    name: "Free",
    price: "$0",
    features: ["5 exports / month", "HD 720p quality", "10 AI templates", "Basic beat detection"],
    cta: "Start free",
    highlight: false,
  },
  {
    name: "Pro",
    price: "$12",
    period: "/mo",
    features: ["Unlimited exports", "4K quality", "All AI templates", "Advanced beat detection", "Priority rendering", "Custom branding"],
    cta: "Get Pro",
    highlight: true,
  },
  {
    name: "Team",
    price: "$39",
    period: "/mo",
    features: ["Everything in Pro", "5 team seats", "Shared templates", "API access", "Analytics dashboard", "Dedicated support"],
    cta: "Contact sales",
    highlight: false,
  },
];

/** Compute plan card styles based on highlight flag — avoids inline nested ternaries. */
function getPlanCardStyle(highlight: boolean): React.CSSProperties {
  if (highlight) {
    return {
      borderRadius: 24, padding: "32px 28px",
      border: "1px solid rgba(139,92,246,0.5)",
      background: "linear-gradient(160deg, rgba(139,92,246,0.12), rgba(236,72,153,0.06))",
      boxShadow: "0 0 60px rgba(139,92,246,0.15), 0 0 0 1px rgba(139,92,246,0.2)",
      position: "relative", overflow: "hidden",
    };
  }
  return {
    borderRadius: 24, padding: "32px 28px",
    border: "1px solid rgba(255,255,255,0.07)",
    background: "rgba(255,255,255,0.025)",
    boxShadow: "none",
    position: "relative", overflow: "hidden",
  };
}

function getPlanCtaStyle(highlight: boolean): React.CSSProperties {
  if (highlight) {
    return {
      display: "block", textAlign: "center", padding: "12px 24px",
      borderRadius: 14, fontSize: 14, fontWeight: 700, textDecoration: "none",
      background: "linear-gradient(135deg, #7c3aed, #ec4899)",
      color: "white", border: "none",
      boxShadow: "0 8px 30px rgba(139,92,246,0.35)",
    };
  }
  return {
    display: "block", textAlign: "center", padding: "12px 24px",
    borderRadius: 14, fontSize: 14, fontWeight: 700, textDecoration: "none",
    background: "rgba(255,255,255,0.06)",
    color: "rgba(255,255,255,0.7)",
    border: "1px solid rgba(255,255,255,0.1)",
    boxShadow: "none",
  };
}

const fadeUp = (delay = 0) => ({
  initial: { opacity: 0, y: 28 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.7, delay, ease: [0.22, 1, 0.36, 1] as const },
});

const fadeUpView = (delay = 0) => ({
  initial: { opacity: 0, y: 28 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true },
  transition: { duration: 0.6, delay, ease: [0.22, 1, 0.36, 1] as const },
});

export default function LandingPage() {
  return (
    <div style={{ backgroundColor: "#080810", minHeight: "100vh", color: "#f2f2f5", fontFamily: "system-ui, sans-serif", overflowX: "hidden" }}>

      {/* ── Ambient Blobs ─────────────────────────────────────── */}
      <div style={{ position: "fixed", inset: 0, pointerEvents: "none", zIndex: 0, overflow: "hidden" }}>
        <div style={{ position: "absolute", top: "-15%", left: "50%", transform: "translateX(-50%)", width: 800, height: 800, borderRadius: "50%", background: "radial-gradient(circle, rgba(139,92,246,0.12) 0%, transparent 70%)", filter: "blur(40px)" }} />
        <div style={{ position: "absolute", top: "30%", right: "-10%", width: 600, height: 600, borderRadius: "50%", background: "radial-gradient(circle, rgba(236,72,153,0.08) 0%, transparent 70%)", filter: "blur(40px)" }} />
        <div style={{ position: "absolute", bottom: "10%", left: "-10%", width: 600, height: 600, borderRadius: "50%", background: "radial-gradient(circle, rgba(6,182,212,0.08) 0%, transparent 70%)", filter: "blur(40px)" }} />
        <div className="bg-grid" style={{ position: "absolute", inset: 0, maskImage: "radial-gradient(ellipse 80% 60% at 50% 0%, black 40%, transparent 100%)", WebkitMaskImage: "radial-gradient(ellipse 80% 60% at 50% 0%, black 40%, transparent 100%)" }} />
      </div>

      {/* ── Navbar ───────────────────────────────────────────── */}
      <nav style={{ position: "relative", zIndex: 50, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "16px 48px", borderBottom: "1px solid rgba(255,255,255,0.05)", backdropFilter: "blur(20px)", WebkitBackdropFilter: "blur(20px)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ width: 34, height: 34, borderRadius: 10, background: "linear-gradient(135deg, #8b5cf6, #ec4899)", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 4px 20px rgba(139,92,246,0.4)" }}>
            <Zap size={16} style={{ fill: "white", color: "white" }} />
          </div>
          <span style={{ fontSize: 16, fontWeight: 800, letterSpacing: "-0.02em", color: "white" }}>AutoJJ</span>
        </div>

        <div style={{ display: "flex", gap: 32 }}>
          {["Features", "Templates", "Pricing"].map((l) => (
            <a key={l} href={`#${l.toLowerCase()}`} style={{ fontSize: 14, color: "rgba(255,255,255,0.45)", textDecoration: "none", transition: "color 0.15s" }}
              onMouseEnter={e => (e.currentTarget.style.color = "white")}
              onMouseLeave={e => (e.currentTarget.style.color = "rgba(255,255,255,0.45)")}
            >{l}</a>
          ))}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Link href="/login" style={{ fontSize: 14, fontWeight: 500, color: "rgba(255,255,255,0.45)", textDecoration: "none", padding: "8px 16px", borderRadius: 8 }}>
            Sign in
          </Link>
          <Link href="/register" style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "9px 20px", borderRadius: 12, background: "linear-gradient(135deg, #8b5cf6, #ec4899)", fontSize: 14, fontWeight: 700, color: "white", textDecoration: "none", boxShadow: "0 4px 20px rgba(139,92,246,0.35)" }}>
            Get started free <ArrowRight size={14} />
          </Link>
        </div>
      </nav>

      {/* ── Hero ─────────────────────────────────────────────── */}
      <section style={{ position: "relative", zIndex: 10, display: "flex", flexDirection: "column", alignItems: "center", padding: "100px 24px 80px", textAlign: "center" }}>
        <motion.div {...fadeUp(0.05)}
          style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: "6px 16px", borderRadius: 99, border: "1px solid rgba(139,92,246,0.3)", background: "rgba(139,92,246,0.08)", marginBottom: 32 }}
        >
          <span style={{ width: 7, height: 7, borderRadius: "50%", background: "#a78bfa", boxShadow: "0 0 8px #a78bfa" }} />
          <span style={{ fontSize: 12, fontWeight: 600, letterSpacing: "0.06em", color: "#c4b5fd" }}>AI-Powered Viral Video Generator</span>
        </motion.div>

        <motion.h1 {...fadeUp(0.1)}
          style={{ maxWidth: 800, fontSize: "clamp(44px, 8vw, 80px)", fontWeight: 900, lineHeight: 1.06, letterSpacing: "-0.035em", color: "white", margin: "0 auto 24px" }}
        >
          Create{" "}
          <span className="text-gradient">viral edits</span>
          <br />in seconds
        </motion.h1>

        <motion.p {...fadeUp(0.15)}
          style={{ maxWidth: 520, fontSize: "clamp(16px, 2.5vw, 19px)", lineHeight: 1.65, color: "rgba(255,255,255,0.42)", margin: "0 auto" }}
        >
          Upload your clips and music. AI detects the beat, auto-cuts, syncs transitions,
          applies velocity effects, and exports your TikTok-ready video.
        </motion.p>

        <motion.div {...fadeUp(0.2)} style={{ display: "flex", gap: 12, marginTop: 40, flexWrap: "wrap", justifyContent: "center" }}>
          <Link href="/register"
            style={{ display: "inline-flex", alignItems: "center", gap: 10, padding: "14px 32px", borderRadius: 16, background: "linear-gradient(135deg, #7c3aed, #8b5cf6, #ec4899)", fontSize: 15, fontWeight: 800, color: "white", textDecoration: "none", boxShadow: "0 8px 40px rgba(139,92,246,0.45)" }}
          >
            Start creating free <ArrowRight size={16} />
          </Link>
          <button style={{ display: "inline-flex", alignItems: "center", gap: 10, padding: "14px 28px", borderRadius: 16, border: "1px solid rgba(255,255,255,0.1)", background: "rgba(255,255,255,0.04)", fontSize: 15, fontWeight: 600, color: "rgba(255,255,255,0.7)", cursor: "pointer", backdropFilter: "blur(12px)" }}>
            <span style={{ width: 30, height: 30, borderRadius: "50%", background: "rgba(255,255,255,0.1)", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <Play size={12} style={{ fill: "white", color: "white", marginLeft: 2 }} />
            </span>
            Watch demo
          </button>
        </motion.div>

        <motion.div {...fadeUp(0.3)} style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 8, marginTop: 48, maxWidth: 640 }}>
          {TEMPLATES.map((t, i) => (
            <motion.span key={t} initial={{ opacity: 0, scale: 0.85 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.35 + i * 0.04 }}
              style={{ padding: "5px 14px", borderRadius: 99, border: "1px solid rgba(255,255,255,0.08)", background: "rgba(255,255,255,0.04)", fontSize: 12, fontWeight: 500, color: "rgba(255,255,255,0.45)" }}
            >{t}</motion.span>
          ))}
        </motion.div>

        <motion.div {...fadeUp(0.4)}
          style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 16, marginTop: 72, width: "100%", maxWidth: 760 }}
        >
          {STATS.map(({ value, label, icon: Icon }) => (
            <div key={label} style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.07)", borderRadius: 20, padding: "24px 16px", textAlign: "center", backdropFilter: "blur(12px)", WebkitBackdropFilter: "blur(12px)" }}>
              <Icon size={16} style={{ color: "#a78bfa", margin: "0 auto 10px", display: "block" }} />
              <div style={{ fontSize: 22, fontWeight: 900, color: "white", letterSpacing: "-0.02em" }}>{value}</div>
              <div style={{ fontSize: 12, color: "rgba(255,255,255,0.3)", marginTop: 4 }}>{label}</div>
            </div>
          ))}
        </motion.div>
      </section>

      {/* ── Features ─────────────────────────────────────────── */}
      <section id="features" style={{ position: "relative", zIndex: 10, padding: "100px 48px" }}>
        <div style={{ maxWidth: 1200, margin: "0 auto" }}>
          <motion.div {...fadeUpView()} style={{ textAlign: "center", marginBottom: 64 }}>
            <div style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "5px 14px", borderRadius: 99, border: "1px solid rgba(139,92,246,0.3)", background: "rgba(139,92,246,0.08)", marginBottom: 20 }}>
              <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase", color: "#a78bfa" }}>Features</span>
            </div>
            <h2 style={{ fontSize: "clamp(28px, 5vw, 48px)", fontWeight: 900, color: "white", letterSpacing: "-0.03em", margin: "0 auto 16px" }}>
              Everything the algorithm <span className="text-gradient">craves</span>
            </h2>
            <p style={{ fontSize: 16, color: "rgba(255,255,255,0.38)", maxWidth: 480, margin: "0 auto" }}>Professional editing techniques, fully automated.</p>
          </motion.div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 16 }}>
            {FEATURES.map((f, i) => (
              <motion.div key={f.title} {...fadeUpView(i * 0.07)}
                style={{ position: "relative", borderRadius: 20, border: "1px solid rgba(255,255,255,0.07)", background: "rgba(255,255,255,0.025)", padding: 28, overflow: "hidden", transition: "all 0.3s" }}
                onMouseEnter={e => { const el = e.currentTarget as HTMLDivElement; el.style.borderColor = f.color + "55"; el.style.boxShadow = `0 20px 60px ${f.shadow}`; el.style.transform = "translateY(-4px)"; }}
                onMouseLeave={e => { const el = e.currentTarget as HTMLDivElement; el.style.borderColor = "rgba(255,255,255,0.07)"; el.style.boxShadow = "none"; el.style.transform = "translateY(0)"; }}
              >
                <div style={{ width: 44, height: 44, borderRadius: 12, background: f.color + "18", display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 18 }}>
                  <f.icon size={20} style={{ color: f.color }} />
                </div>
                <h3 style={{ fontSize: 15, fontWeight: 700, color: "white", marginBottom: 10 }}>{f.title}</h3>
                <p style={{ fontSize: 13.5, lineHeight: 1.65, color: "rgba(255,255,255,0.38)", margin: 0 }}>{f.desc}</p>
                <div style={{ position: "absolute", bottom: -32, right: -32, width: 80, height: 80, borderRadius: "50%", background: f.color + "22", filter: "blur(24px)", pointerEvents: "none" }} />
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ── How it works ─────────────────────────────────────── */}
      <section style={{ position: "relative", zIndex: 10, padding: "100px 48px" }}>
        <div style={{ maxWidth: 900, margin: "0 auto" }}>
          <motion.div {...fadeUpView()} style={{ textAlign: "center", marginBottom: 64 }}>
            <div style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "5px 14px", borderRadius: 99, border: "1px solid rgba(6,182,212,0.3)", background: "rgba(6,182,212,0.08)", marginBottom: 20 }}>
              <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase", color: "#22d3ee" }}>How it works</span>
            </div>
            <h2 style={{ fontSize: "clamp(28px, 5vw, 48px)", fontWeight: 900, color: "white", letterSpacing: "-0.03em" }}>
              Three steps to <span className="text-gradient">go viral</span>
            </h2>
          </motion.div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 2, position: "relative" }}>
            <div style={{ position: "absolute", top: 32, left: "16.6%", right: "16.6%", height: 1, background: "linear-gradient(90deg, rgba(139,92,246,0.4), rgba(236,72,153,0.4), rgba(6,182,212,0.4))", zIndex: 0 }} />
            {[
              { step: "01", title: "Upload", desc: "Drop your video clips and pick a music track.", color: "#8b5cf6" },
              { step: "02", title: "Configure", desc: "Choose a template or let AI decide the style.", color: "#ec4899" },
              { step: "03", title: "Export", desc: "Download your viral-ready video in under 90s.", color: "#06b6d4" },
            ].map((s, i) => (
              <motion.div key={s.step} {...fadeUpView(i * 0.12)}
                style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", padding: "0 24px", position: "relative", zIndex: 1 }}
              >
                <div style={{ width: 64, height: 64, borderRadius: "50%", background: s.color + "18", border: `2px solid ${s.color}44`, display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 24, backdropFilter: "blur(12px)" }}>
                  <span style={{ fontSize: 18, fontWeight: 900, color: s.color }}>{s.step}</span>
                </div>
                <h3 style={{ fontSize: 18, fontWeight: 800, color: "white", marginBottom: 10 }}>{s.title}</h3>
                <p style={{ fontSize: 14, lineHeight: 1.6, color: "rgba(255,255,255,0.4)", margin: 0 }}>{s.desc}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Pricing ──────────────────────────────────────────── */}
      <section id="pricing" style={{ position: "relative", zIndex: 10, padding: "100px 48px" }}>
        <div style={{ maxWidth: 1100, margin: "0 auto" }}>
          <motion.div {...fadeUpView()} style={{ textAlign: "center", marginBottom: 64 }}>
            <div style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "5px 14px", borderRadius: 99, border: "1px solid rgba(249,115,22,0.3)", background: "rgba(249,115,22,0.08)", marginBottom: 20 }}>
              <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase", color: "#fb923c" }}>Pricing</span>
            </div>
            <h2 style={{ fontSize: "clamp(28px, 5vw, 48px)", fontWeight: 900, color: "white", letterSpacing: "-0.03em" }}>
              Simple, <span className="text-gradient">transparent</span> pricing
            </h2>
          </motion.div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 20, alignItems: "start" }}>
            {PLANS.map((plan, i) => (
              <motion.div key={plan.name} {...fadeUpView(i * 0.1)}
                style={getPlanCardStyle(plan.highlight)}
              >
                {plan.highlight && (
                  <div style={{ position: "absolute", top: -1, left: "50%", transform: "translateX(-50%)", background: "linear-gradient(135deg, #8b5cf6, #ec4899)", borderRadius: "0 0 12px 12px", padding: "4px 16px", fontSize: 11, fontWeight: 700, color: "white", letterSpacing: "0.06em", whiteSpace: "nowrap" }}>
                    MOST POPULAR
                  </div>
                )}
                <div style={{ fontSize: 14, fontWeight: 600, color: plan.highlight ? "#c4b5fd" : "rgba(255,255,255,0.5)", marginBottom: 12 }}>{plan.name}</div>
                <div style={{ display: "flex", alignItems: "baseline", gap: 4, marginBottom: 6 }}>
                  <span style={{ fontSize: 44, fontWeight: 900, color: "white", letterSpacing: "-0.03em" }}>{plan.price}</span>
                  {plan.period && <span style={{ fontSize: 16, color: "rgba(255,255,255,0.4)" }}>{plan.period}</span>}
                </div>
                <div style={{ height: 1, background: "rgba(255,255,255,0.07)", margin: "24px 0" }} />
                <ul style={{ listStyle: "none", padding: 0, margin: "0 0 28px", display: "flex", flexDirection: "column", gap: 12 }}>
                  {plan.features.map((feat) => (
                    <li key={feat} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13.5, color: "rgba(255,255,255,0.65)" }}>
                      <Check size={14} style={{ color: plan.highlight ? "#a78bfa" : "#22c55e", flexShrink: 0 }} />
                      {feat}
                    </li>
                  ))}
                </ul>
                <Link href="/register" style={getPlanCtaStyle(plan.highlight)}>
                  {plan.cta}
                </Link>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Final CTA ─────────────────────────────────────────── */}
      <section style={{ position: "relative", zIndex: 10, padding: "80px 48px 120px", textAlign: "center" }}>
        <motion.div {...fadeUpView()} style={{ maxWidth: 700, margin: "0 auto", position: "relative" }}>
          <div style={{ position: "absolute", inset: 0, margin: "0 auto", width: "60%", background: "radial-gradient(ellipse, rgba(139,92,246,0.15), transparent 70%)", filter: "blur(40px)", pointerEvents: "none" }} />
          <div style={{ position: "relative", borderRadius: 32, border: "1px solid rgba(139,92,246,0.25)", background: "rgba(255,255,255,0.02)", padding: "60px 48px", backdropFilter: "blur(20px)", WebkitBackdropFilter: "blur(20px)" }}>
            <div style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "5px 14px", borderRadius: 99, border: "1px solid rgba(139,92,246,0.3)", background: "rgba(139,92,246,0.08)", marginBottom: 24 }}>
              <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase", color: "#a78bfa" }}>Get started</span>
            </div>
            <h2 style={{ fontSize: "clamp(28px, 5vw, 52px)", fontWeight: 900, color: "white", letterSpacing: "-0.03em", marginBottom: 16 }}>
              Start going <span className="text-gradient">viral today</span>
            </h2>
            <p style={{ fontSize: 16, color: "rgba(255,255,255,0.38)", marginBottom: 40 }}>Free forever. No credit card required.</p>
            <Link href="/register" style={{ display: "inline-flex", alignItems: "center", gap: 10, padding: "15px 40px", borderRadius: 16, background: "linear-gradient(135deg, #7c3aed, #8b5cf6, #ec4899)", fontSize: 15, fontWeight: 800, color: "white", textDecoration: "none", boxShadow: "0 8px 40px rgba(139,92,246,0.45)" }}>
              Create your first edit free <ChevronRight size={18} />
            </Link>
          </div>
        </motion.div>
      </section>

      {/* ── Footer ────────────────────────────────────────────── */}
      <footer style={{ position: "relative", zIndex: 10, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "20px 48px", borderTop: "1px solid rgba(255,255,255,0.04)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <div style={{ width: 26, height: 26, borderRadius: 7, background: "linear-gradient(135deg, #8b5cf6, #ec4899)", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Zap size={12} style={{ fill: "white", color: "white" }} />
          </div>
          <span style={{ fontSize: 13, fontWeight: 700, color: "rgba(255,255,255,0.35)" }}>AutoJJ</span>
        </div>
        <p style={{ fontSize: 13, color: "rgba(255,255,255,0.18)" }}>© 2026 AutoJJ. All rights reserved.</p>
        <div style={{ display: "flex", gap: 20 }}>
          {["Privacy", "Terms"].map((l) => (
            <a key={l} href="#" style={{ fontSize: 12, color: "rgba(255,255,255,0.2)", textDecoration: "none" }}>{l}</a>
          ))}
        </div>
      </footer>
    </div>
  );
}