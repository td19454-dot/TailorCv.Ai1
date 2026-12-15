(() => {
  // sidebar.css
  var sidebar_default = `/* TailorCV Auto Apply \u2014 Injected Sidebar Styles */\r
\r
#tailorcv-sidebar {\r
  position: fixed !important;\r
  top: 0 !important;\r
  right: 0 !important;\r
  width: 380px !important;\r
  max-width: calc(100vw - 16px) !important;\r
  height: 100vh !important;\r
  display: flex !important;\r
  flex-direction: column !important;\r
  background: linear-gradient(160deg, #0f1629, #0e1a2e) !important;\r
  border: none !important;\r
  border-left: 1px solid rgba(79, 127, 255, 0.3) !important;\r
  border-radius: 0 !important;\r
  box-shadow: -4px 0 24px rgba(0, 0, 0, 0.45) !important;\r
  z-index: 2147483647 !important;\r
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif !important;\r
  font-size: 15px !important;\r
  color: #f1f5f9 !important;\r
  padding: 0 !important;\r
  transition: transform 0.25s ease !important;\r
  overflow: hidden !important;\r
}\r
\r
/* Header and tabs stay put; only this part scrolls. */\r
.tcv-scroll {\r
  flex: 1 1 auto !important;\r
  min-height: 0 !important;\r
  overflow-y: auto !important;\r
  overscroll-behavior: contain !important;\r
  padding: 4px 16px 20px !important;\r
  scrollbar-width: thin !important;\r
  scrollbar-color: rgba(255,255,255,0.12) transparent !important;\r
}\r
\r
#tailorcv-sidebar.tcv-collapsed {\r
  /* 120% of the panel's own width guarantees it clears fully off-screen\r
     (including box-shadow) instead of leaving a text sliver visible. */\r
  transform: translateX(120%) !important;\r
}\r
\r
/* Small icon-only launcher shown in place of the panel while collapsed. */\r
#tailorcv-launcher {\r
  position: fixed !important;\r
  top: 80px !important;\r
  right: 0 !important;\r
  width: 56px !important;\r
  height: 56px !important;\r
  display: none !important;\r
  align-items: center !important;\r
  justify-content: center !important;\r
  background: linear-gradient(160deg, #0f1629, #0e1a2e) !important;\r
  border: 1px solid rgba(79, 127, 255, 0.3) !important;\r
  border-right: none !important;\r
  border-radius: 12px 0 0 12px !important;\r
  box-shadow: -4px 0 24px rgba(0, 0, 0, 0.45) !important;\r
  z-index: 2147483647 !important;\r
  cursor: pointer !important;\r
  padding: 0 !important;\r
}\r
\r
#tailorcv-launcher.tcv-visible {\r
  display: flex !important;\r
}\r
\r
#tailorcv-launcher img {\r
  width: 34px !important;\r
  height: 34px !important;\r
  border-radius: 8px !important;\r
  pointer-events: none !important;\r
}\r
\r
#tailorcv-sidebar * {\r
  box-sizing: border-box !important;\r
  font-family: inherit !important;\r
  line-height: 1.4 !important;\r
}\r
\r
.tcv-header {\r
  position: relative !important;\r
  flex: 0 0 auto !important;\r
  display: flex !important;\r
  align-items: center !important;\r
  justify-content: space-between !important;\r
  padding: 16px 16px 12px !important;\r
}\r
\r
/* Segmented tab bar under the header. */\r
.tcv-tabs {\r
  flex: 0 0 auto !important;\r
  display: flex !important;\r
  gap: 4px !important;\r
  margin: 0 16px 14px !important;\r
  padding: 4px !important;\r
  border-radius: 12px !important;\r
  background: rgba(255,255,255,0.04) !important;\r
  border: 1px solid rgba(255,255,255,0.07) !important;\r
}\r
.tcv-tabs.tcv-hidden { display: none !important; }\r
.tcv-tab {\r
  flex: 1 1 0 !important;\r
  display: inline-flex !important;\r
  align-items: center !important;\r
  justify-content: center !important;\r
  gap: 6px !important;\r
  padding: 9px 6px !important;\r
  border: none !important;\r
  border-radius: 9px !important;\r
  background: none !important;\r
  color: #8da3c6 !important;\r
  font-size: 13.5px !important;\r
  font-weight: 600 !important;\r
  cursor: pointer !important;\r
  transition: background 0.15s, color 0.15s !important;\r
}\r
.tcv-tab svg { flex: 0 0 auto !important; }\r
.tcv-tab:hover:not(:disabled):not(.tcv-active) { color: #eaf1ff !important; background: rgba(255,255,255,0.04) !important; }\r
.tcv-tab.tcv-active {\r
  background: rgba(79,127,255,0.16) !important;\r
  color: #93b4ff !important;\r
  box-shadow: inset 0 0 0 1px rgba(79,127,255,0.3) !important;\r
}\r
.tcv-tab:disabled { opacity: 0.4 !important; cursor: not-allowed !important; }\r
\r
/* \u2500\u2500 Cards (job view) \u2500\u2500 */\r
.tcv-card {\r
  display: block !important;\r
  width: 100% !important;\r
  margin: 0 0 12px !important;\r
  border-radius: 12px !important;\r
  background: rgba(255,255,255,0.04) !important;\r
  border: 1px solid rgba(255,255,255,0.08) !important;\r
  color: #eaf1ff !important;\r
  text-align: left !important;\r
}\r
\r
.tcv-job-main {\r
  display: flex !important;\r
  align-items: flex-start !important;\r
  gap: 12px !important;\r
  padding: 14px !important;\r
}\r
.tcv-job-avatar {\r
  flex: 0 0 44px !important;\r
  width: 44px !important;\r
  height: 44px !important;\r
  display: flex !important;\r
  align-items: center !important;\r
  justify-content: center !important;\r
  border-radius: 10px !important;\r
  background: rgba(79,127,255,0.14) !important;\r
  color: #93b4ff !important;\r
  font-size: 18px !important;\r
  font-weight: 700 !important;\r
}\r
/* The employer's logo in the avatar tile, on white like most logos expect. */\r
.tcv-job-avatar.tcv-has-logo {\r
  background: #ffffff !important;\r
  padding: 4px !important;\r
  overflow: hidden !important;\r
}\r
.tcv-job-avatar img {\r
  width: 100% !important;\r
  height: 100% !important;\r
  object-fit: contain !important;\r
  border-radius: 6px !important;\r
  display: block !important;\r
}\r
.tcv-job-text { min-width: 0 !important; }\r
.tcv-job-title {\r
  font-size: 17px !important;\r
  font-weight: 700 !important;\r
  color: #f1f5f9 !important;\r
  line-height: 1.3 !important;\r
  overflow-wrap: anywhere !important;\r
}\r
.tcv-job-meta {\r
  margin-top: 3px !important;\r
  font-size: 12.5px !important;\r
  color: #7e8ba3 !important;\r
}\r
.tcv-job-foot {\r
  padding: 10px 14px !important;\r
  border-top: 1px solid rgba(255,255,255,0.07) !important;\r
  font-size: 12.5px !important;\r
  color: #7e8ba3 !important;\r
}\r
.tcv-job-foot a {\r
  color: #93c5fd !important;\r
  text-decoration: none !important;\r
  font-weight: 600 !important;\r
  cursor: pointer !important;\r
}\r
.tcv-job-foot a:hover { text-decoration: underline !important; }\r
\r
/* The one loud button in the view. */\r
.tcv-btn.tcv-btn-cta {\r
  display: flex !important;\r
  align-items: center !important;\r
  justify-content: center !important;\r
  gap: 8px !important;\r
  min-height: 52px !important;\r
  margin-bottom: 12px !important;\r
  font-size: 17px !important;\r
  font-weight: 700 !important;\r
  border-radius: 12px !important;\r
  box-shadow: 0 6px 18px rgba(79,127,255,0.28) !important;\r
}\r
.tcv-btn-cta span { font-size: 13px !important; }\r
\r
.tcv-btn-outline-accent {\r
  background: rgba(79,127,255,0.08) !important;\r
  color: #93b4ff !important;\r
  border: 1px solid rgba(79,127,255,0.55) !important;\r
  margin-bottom: 0 !important;\r
}\r
.tcv-btn-outline-accent:hover:not(:disabled) { background: rgba(79,127,255,0.16) !important; }\r
.tcv-af-panel .tcv-btn-outline-accent { margin-bottom: 8px !important; }\r
\r
.tcv-resume-card { padding: 14px !important; }\r
.tcv-card-head {\r
  display: flex !important;\r
  align-items: center !important;\r
  gap: 8px !important;\r
  margin-bottom: 12px !important;\r
  font-size: 15px !important;\r
  font-weight: 700 !important;\r
  color: #eaf1ff !important;\r
}\r
.tcv-card-head svg { color: #8da3c6 !important; }\r
.tcv-resume-file {\r
  display: flex !important;\r
  align-items: center !important;\r
  justify-content: space-between !important;\r
  gap: 8px !important;\r
  padding: 11px 12px !important;\r
  margin-bottom: 14px !important;\r
  border-radius: 10px !important;\r
  background: rgba(255,255,255,0.03) !important;\r
  border: 1px solid rgba(255,255,255,0.1) !important;\r
  text-decoration: none !important;\r
  color: #eaf1ff !important;\r
}\r
.tcv-resume-file:hover { border-color: rgba(79,127,255,0.45) !important; }\r
.tcv-resume-name {\r
  font-size: 13.5px !important;\r
  font-weight: 600 !important;\r
  overflow: hidden !important;\r
  text-overflow: ellipsis !important;\r
  white-space: nowrap !important;\r
}\r
.tcv-chev {\r
  color: #7e8ba3 !important;\r
  font-size: 18px !important;\r
  line-height: 1 !important;\r
}\r
\r
.tcv-row-card {\r
  display: flex !important;\r
  align-items: center !important;\r
  gap: 10px !important;\r
  padding: 14px !important;\r
  cursor: pointer !important;\r
  font-size: 15px !important;\r
  transition: border-color 0.15s !important;\r
}\r
.tcv-row-card svg { color: #8da3c6 !important; flex: 0 0 auto !important; }\r
.tcv-row-card:hover:not(:disabled) { border-color: rgba(79,127,255,0.45) !important; }\r
.tcv-row-card:disabled { opacity: 0.45 !important; cursor: not-allowed !important; }\r
.tcv-row-title { flex: 1 1 auto !important; font-weight: 700 !important; }\r
.tcv-row-meta {\r
  display: inline-flex !important;\r
  align-items: center !important;\r
  gap: 6px !important;\r
  font-size: 13px !important;\r
  color: #7e8ba3 !important;\r
}\r
\r
.tcv-header-actions {\r
  display: flex !important;\r
  align-items: center !important;\r
  gap: 4px !important;\r
}\r
\r
.tcv-brand {\r
  display: flex !important;\r
  align-items: center !important;\r
  gap: 8px !important;\r
}\r
\r
.tcv-logo-icon {\r
  width: 26px !important;\r
  height: 26px !important;\r
  border-radius: 6px !important;\r
  display: block !important;\r
}\r
\r
.tcv-logo {\r
  font-size: 20px !important;\r
  font-weight: 700 !important;\r
  background: linear-gradient(135deg, #4f7fff, #c9b8ff) !important;\r
  -webkit-background-clip: text !important;\r
  -webkit-text-fill-color: transparent !important;\r
  background-clip: text !important;\r
}\r
\r
.tcv-toggle {\r
  cursor: pointer !important;\r
  color: #64748b !important;\r
  font-size: 18px !important;\r
  background: none !important;\r
  border: none !important;\r
  padding: 4px !important;\r
  border-radius: 6px !important;\r
  line-height: 1 !important;\r
  display: inline-flex !important;\r
  align-items: center !important;\r
}\r
.tcv-toggle:hover { background: rgba(255,255,255,0.08) !important; }\r
\r
/* Dev builds only: the delayed page-structure capture. Dashed amber so it is\r
   never mistaken for a product control. */\r
.tcv-dev-capture {\r
  cursor: pointer !important;\r
  font: 600 11px/1 inherit !important;\r
  color: #fcd34d !important;\r
  background: rgba(245,158,11,0.10) !important;\r
  border: 1px dashed rgba(245,158,11,0.55) !important;\r
  border-radius: 6px !important;\r
  padding: 5px 7px !important;\r
  margin-right: 4px !important;\r
  white-space: nowrap !important;\r
}\r
.tcv-dev-capture:hover { background: rgba(245,158,11,0.2) !important; }\r
\r
/* Account menu: only shown once GET_PROFILE confirms a logged-in session.\r
   The trigger is a round avatar carrying the user's initial, so it reads as\r
   an account icon rather than another toolbar action. */\r
.tcv-account-btn {\r
  display: none !important;\r
  align-items: center !important;\r
  justify-content: center !important;\r
  width: 24px !important;\r
  height: 24px !important;\r
  cursor: pointer !important;\r
  color: #fff !important;\r
  font-size: 12px !important;\r
  font-weight: 700 !important;\r
  text-transform: uppercase !important;\r
  background: linear-gradient(135deg, #4f7fff, #7c3aed) !important;\r
  border: none !important;\r
  border-radius: 50% !important;\r
  padding: 0 !important;\r
  line-height: 1 !important;\r
}\r
.tcv-account-btn.tcv-visible { display: inline-flex !important; }\r
.tcv-account-btn:hover { opacity: 0.85 !important; }\r
\r
.tcv-account-menu {\r
  display: none !important;\r
  position: absolute !important;\r
  top: 100% !important;\r
  right: 0 !important;\r
  margin-top: 8px !important;\r
  width: 210px !important;\r
  background: #101a30 !important;\r
  border: 1px solid rgba(255,255,255,0.14) !important;\r
  border-radius: 10px !important;\r
  box-shadow: 0 8px 24px rgba(0,0,0,0.4) !important;\r
  padding: 8px !important;\r
  z-index: 10 !important;\r
}\r
.tcv-account-menu.tcv-visible { display: block !important; }\r
\r
.tcv-account-email {\r
  font-size: 12px !important;\r
  color: #8da3c6 !important;\r
  padding: 4px 8px 8px !important;\r
  margin-bottom: 4px !important;\r
  border-bottom: 1px solid rgba(255,255,255,0.08) !important;\r
  word-break: break-all !important;\r
}\r
\r
.tcv-account-item {\r
  display: block !important;\r
  width: 100% !important;\r
  text-align: left !important;\r
  background: none !important;\r
  border: none !important;\r
  color: #eaf1ff !important;\r
  font-size: 13px !important;\r
  font-weight: 400 !important;\r
  text-decoration: none !important;\r
  padding: 8px !important;\r
  border-radius: 6px !important;\r
  cursor: pointer !important;\r
}\r
.tcv-account-item:hover:not(:disabled) { background: rgba(255,255,255,0.08) !important; }\r
\r
.tcv-account-logout {\r
  color: #fca5a5 !important;\r
}\r
.tcv-account-logout:disabled { opacity: 0.6 !important; cursor: not-allowed !important; }\r
\r
.tcv-stats {\r
  display: flex !important;\r
  gap: 8px !important;\r
  margin-bottom: 16px !important;\r
}\r
\r
.tcv-stat {\r
  flex: 1 !important;\r
  text-align: center !important;\r
  padding: 10px 6px !important;\r
  border-radius: 10px !important;\r
  background: rgba(255,255,255,0.05) !important;\r
}\r
\r
.tcv-stat-num {\r
  font-size: 22px !important;\r
  font-weight: 700 !important;\r
  display: block !important;\r
}\r
.tcv-stat-num.tcv-blue  { color: #60a5fa !important; }\r
.tcv-stat-num.tcv-green { color: #4ade80 !important; }\r
.tcv-stat-num.tcv-red   { color: #f87171 !important; }\r
\r
.tcv-stat-label {\r
  font-size: 10px !important;\r
  color: #64748b !important;\r
  text-transform: uppercase !important;\r
  letter-spacing: 0.06em !important;\r
}\r
\r
.tcv-btn {\r
  width: 100% !important;\r
  padding: 13px 16px !important;\r
  border: none !important;\r
  border-radius: 10px !important;\r
  font-size: 15px !important;\r
  font-weight: 600 !important;\r
  cursor: pointer !important;\r
  margin-bottom: 8px !important;\r
  transition: opacity 0.2s !important;\r
}\r
.tcv-btn:disabled { opacity: 0.45 !important; cursor: not-allowed !important; }\r
\r
.tcv-btn-start {\r
  background: linear-gradient(135deg, #4f7fff, #7c3aed) !important;\r
  color: #fff !important;\r
}\r
.tcv-btn-start:hover:not(:disabled) { opacity: 0.88 !important; }\r
\r
.tcv-btn-stop {\r
  background: rgba(239,68,68,0.18) !important;\r
  color: #f87171 !important;\r
  border: 1px solid rgba(239,68,68,0.35) !important;\r
}\r
.tcv-btn-stop:hover { background: rgba(239,68,68,0.28) !important; }\r
\r
.tcv-btn-outline {\r
  background: rgba(255,255,255,0.04) !important;\r
  color: #eaf1ff !important;\r
  border: 1px solid rgba(255,255,255,0.18) !important;\r
}\r
.tcv-btn-outline:hover { background: rgba(255,255,255,0.09) !important; }\r
\r
.tcv-divider {\r
  display: flex !important;\r
  align-items: center !important;\r
  gap: 10px !important;\r
  margin: 14px 0 !important;\r
  color: #64748b !important;\r
  font-size: 11px !important;\r
  text-transform: uppercase !important;\r
  letter-spacing: 0.06em !important;\r
}\r
.tcv-divider::before, .tcv-divider::after {\r
  content: '' !important;\r
  flex: 1 !important;\r
  height: 1px !important;\r
  background: rgba(255,255,255,0.08) !important;\r
}\r
\r
.tcv-login-links {\r
  display: flex !important;\r
  justify-content: space-between !important;\r
  margin-top: 10px !important;\r
  gap: 10px !important;\r
}\r
.tcv-login-links .tcv-link { font-size: 13px !important; }\r
\r
.tcv-status-text {\r
  font-size: 13px !important;\r
  color: #64748b !important;\r
  text-align: center !important;\r
  margin: 6px 0 10px !important;\r
  min-height: 18px !important;\r
}\r
.tcv-status-text.tcv-ok    { color: #86efac !important; }\r
.tcv-status-text.tcv-error { color: #fca5a5 !important; }\r
\r
.tcv-loading-anim {\r
  display: flex !important;\r
  align-items: center !important;\r
  justify-content: center !important;\r
  padding: 28px 0 4px !important;\r
}\r
.tcv-loading-anim svg,\r
.tcv-loading-anim img {\r
  width: 84px !important;\r
  height: 84px !important;\r
  display: block !important;\r
}\r
\r
.tcv-loading-label {\r
  text-align: center !important;\r
  font-size: 13px !important;\r
  font-weight: 600 !important;\r
  color: #4ade80 !important;\r
  padding-bottom: 24px !important;\r
}\r
\r
.tcv-progress-wrap {\r
  display: none !important;\r
  align-items: center !important;\r
  justify-content: center !important;\r
  margin: 14px 0 4px !important;\r
}\r
.tcv-progress-wrap.tcv-visible {\r
  display: flex !important;\r
}\r
\r
.tcv-progress-circle {\r
  position: relative !important;\r
  width: 88px !important;\r
  height: 88px !important;\r
}\r
\r
.tcv-progress-ring {\r
  transform: rotate(-90deg) !important;\r
}\r
\r
.tcv-progress-track {\r
  fill: none !important;\r
  stroke: rgba(255,255,255,0.08) !important;\r
  stroke-width: 6 !important;\r
}\r
\r
.tcv-progress-bar {\r
  fill: none !important;\r
  stroke: url(#tcvProgressGradient) !important;\r
  stroke-width: 6 !important;\r
  stroke-linecap: round !important;\r
}\r
\r
.tcv-progress-pct {\r
  position: absolute !important;\r
  inset: 0 !important;\r
  display: flex !important;\r
  align-items: center !important;\r
  justify-content: center !important;\r
  font-size: 18px !important;\r
  font-weight: 700 !important;\r
  color: #eaf1ff !important;\r
  transition: opacity 0.25s ease !important;\r
}\r
.tcv-success-tick {\r
  display: none !important;\r
  align-items: center !important;\r
  justify-content: center !important;\r
  width: 100% !important;\r
  height: 170px !important;\r
}\r
.tcv-success-tick.tcv-visible {\r
  display: flex !important;\r
}\r
.tcv-success-tick svg,\r
.tcv-success-tick img {\r
  width: 170px !important;\r
  height: 170px !important;\r
  display: block !important;\r
}\r
\r
.tcv-score-card {\r
  display: none !important;\r
  align-items: center !important;\r
  justify-content: center !important;\r
  gap: 16px !important;\r
  padding: 16px 12px !important;\r
  margin: 4px 0 !important;\r
  border-radius: 12px !important;\r
  background: linear-gradient(160deg, rgba(79,127,255,0.12), rgba(74,222,128,0.12)) !important;\r
  border: 1px solid rgba(74,222,128,0.3) !important;\r
}\r
.tcv-score-card.tcv-visible {\r
  display: flex !important;\r
}\r
\r
/* Skills the job asked for that the resume evidences nowhere. Deliberately\r
   quieter than the score card next to it: this is information, not a result. */\r
.tcv-skill-gaps {\r
  padding: 12px !important;\r
  margin: 4px 0 !important;\r
  border-radius: 12px !important;\r
  background: rgba(255,255,255,0.03) !important;\r
  border: 1px solid rgba(148,163,184,0.18) !important;\r
}\r
.tcv-skill-gaps-title {\r
  font-size: 11px !important;\r
  font-weight: 700 !important;\r
  letter-spacing: .04em !important;\r
  text-transform: uppercase !important;\r
  color: #94a3b8 !important;\r
  margin-bottom: 8px !important;\r
}\r
.tcv-skill-gaps-pills {\r
  display: flex !important;\r
  flex-wrap: wrap !important;\r
  gap: 6px !important;\r
}\r
.tcv-skill-gap-pill {\r
  display: inline-block !important;\r
  padding: 3px 9px !important;\r
  border-radius: 999px !important;\r
  font-size: 11px !important;\r
  font-weight: 600 !important;\r
  color: #cbd5e1 !important;\r
  background: rgba(79,127,255,0.14) !important;\r
  border: 1px solid rgba(79,127,255,0.28) !important;\r
}\r
.tcv-skill-gap-pill.added {\r
  color: #6ee7b7 !important;\r
  background: rgba(16,185,129,0.16) !important;\r
  border: 1px solid rgba(16,185,129,0.35) !important;\r
}\r
.tcv-skill-gaps-note {\r
  margin-top: 8px !important;\r
  font-size: 10.5px !important;\r
  line-height: 1.45 !important;\r
  color: #7e8ba3 !important;\r
}\r
.tcv-skill-gaps-note.tcv-error { color: #fca5a5 !important; }\r
\r
/* Post-tailor skills pop-up: the download waits on this, so it is the loudest\r
   thing in the panel while it is up. */\r
.tcv-skill-prompt {\r
  padding: 14px !important;\r
  margin: 6px 0 !important;\r
  border-radius: 12px !important;\r
  background: rgba(79,127,255,0.08) !important;\r
  border: 1px solid rgba(79,127,255,0.35) !important;\r
}\r
.tcv-skill-prompt-title {\r
  font-size: 13px !important;\r
  font-weight: 700 !important;\r
  line-height: 1.35 !important;\r
  color: #eaf1ff !important;\r
}\r
.tcv-skill-prompt-sub {\r
  margin: 4px 0 10px !important;\r
  font-size: 11.5px !important;\r
  line-height: 1.45 !important;\r
  color: #a5b4cf !important;\r
}\r
.tcv-skill-prompt-pills {\r
  display: flex !important;\r
  flex-wrap: wrap !important;\r
  gap: 6px !important;\r
  margin-bottom: 12px !important;\r
}\r
.tcv-skill-prompt-pill {\r
  padding: 4px 10px !important;\r
  border-radius: 999px !important;\r
  font-size: 11.5px !important;\r
  font-weight: 600 !important;\r
  cursor: pointer !important;\r
  color: #cbd5e1 !important;\r
  background: rgba(255,255,255,0.04) !important;\r
  border: 1px solid rgba(148,163,184,0.35) !important;\r
}\r
.tcv-skill-prompt-pill[aria-pressed="true"] {\r
  color: #6ee7b7 !important;\r
  background: rgba(16,185,129,0.16) !important;\r
  border-color: rgba(16,185,129,0.5) !important;\r
}\r
.tcv-skill-prompt-pill[aria-pressed="true"]::before { content: "\u2713 " !important; }\r
.tcv-skill-prompt-actions {\r
  display: flex !important;\r
  flex-direction: column !important;\r
  gap: 6px !important;\r
}\r
.tcv-skill-btn {\r
  width: 100% !important;\r
  padding: 8px 10px !important;\r
  border-radius: 8px !important;\r
  font-size: 12.5px !important;\r
  font-weight: 600 !important;\r
  cursor: pointer !important;\r
  color: #eaf1ff !important;\r
  background: rgba(255,255,255,0.06) !important;\r
  border: 1px solid rgba(255,255,255,0.16) !important;\r
}\r
.tcv-skill-btn:hover:not(:disabled) { background: rgba(255,255,255,0.12) !important; }\r
.tcv-skill-btn-primary {\r
  background: linear-gradient(135deg, #4f7fff, #7c3aed) !important;\r
  border-color: transparent !important;\r
}\r
.tcv-skill-btn-primary:hover:not(:disabled) { opacity: 0.9 !important; background: linear-gradient(135deg, #4f7fff, #7c3aed) !important; }\r
.tcv-skill-btn:disabled { opacity: 0.5 !important; cursor: not-allowed !important; }\r
.tcv-skill-notnow {\r
  display: block !important;\r
  margin: 8px auto 0 !important;\r
  background: none !important;\r
  border: none !important;\r
  font-size: 11px !important;\r
  color: #8da3c6 !important;\r
  text-decoration: underline !important;\r
  cursor: pointer !important;\r
}\r
.tcv-skill-notnow:disabled { opacity: 0.5 !important; cursor: not-allowed !important; }\r
\r
/* Account-menu switch for "Add missing skills automatically". */\r
.tcv-account-switch {\r
  display: flex !important;\r
  align-items: center !important;\r
  justify-content: space-between !important;\r
  gap: 8px !important;\r
  line-height: 1.3 !important;\r
}\r
.tcv-account-switch input {\r
  position: absolute !important;\r
  opacity: 0 !important;\r
  width: 0 !important;\r
  height: 0 !important;\r
}\r
.tcv-switch-track {\r
  position: relative !important;\r
  flex: 0 0 30px !important;\r
  width: 30px !important;\r
  height: 17px !important;\r
  border-radius: 999px !important;\r
  background: rgba(255,255,255,0.18) !important;\r
  transition: background .15s !important;\r
}\r
.tcv-switch-track::after {\r
  content: "" !important;\r
  position: absolute !important;\r
  top: 2px !important;\r
  left: 2px !important;\r
  width: 13px !important;\r
  height: 13px !important;\r
  border-radius: 50% !important;\r
  background: #fff !important;\r
  transition: transform .15s !important;\r
}\r
.tcv-account-switch input:checked + .tcv-switch-track { background: #10b981 !important; }\r
.tcv-account-switch input:checked + .tcv-switch-track::after { transform: translateX(13px) !important; }\r
.tcv-account-switch input:disabled + .tcv-switch-track { opacity: 0.5 !important; }\r
\r
.tcv-changes-panel {\r
  padding: 0 !important;\r
  margin: 4px 0 !important;\r
  border-radius: 12px !important;\r
  background: rgba(255,255,255,0.03) !important;\r
  border: 1px solid rgba(148,163,184,0.18) !important;\r
  overflow: hidden !important;\r
}\r
.tcv-changes-toggle {\r
  display: flex !important;\r
  align-items: center !important;\r
  justify-content: space-between !important;\r
  width: 100% !important;\r
  padding: 12px !important;\r
  background: none !important;\r
  border: none !important;\r
  cursor: pointer !important;\r
  font-size: 11px !important;\r
  font-weight: 700 !important;\r
  letter-spacing: .04em !important;\r
  text-transform: uppercase !important;\r
  color: #94a3b8 !important;\r
}\r
.tcv-changes-toggle .tcv-changes-chevron {\r
  transition: transform 0.2s ease !important;\r
  font-size: 10px !important;\r
}\r
.tcv-changes-panel.tcv-changes-open .tcv-changes-chevron {\r
  transform: rotate(180deg) !important;\r
}\r
.tcv-changes-body {\r
  display: none !important;\r
  padding: 0 12px 12px !important;\r
}\r
.tcv-changes-panel.tcv-changes-open .tcv-changes-body {\r
  display: block !important;\r
}\r
.tcv-changes-entry-label {\r
  font-size: 10.5px !important;\r
  font-weight: 700 !important;\r
  color: #cbd5e1 !important;\r
  margin: 8px 0 4px !important;\r
}\r
.tcv-changes-bullet {\r
  font-size: 10.5px !important;\r
  line-height: 1.5 !important;\r
  margin: 6px 0 !important;\r
}\r
.tcv-changes-before {\r
  color: #7e8ba3 !important;\r
  text-decoration: line-through !important;\r
}\r
.tcv-changes-after {\r
  color: #e2e8f0 !important;\r
  margin-top: 2px !important;\r
}\r
.tcv-changes-tag {\r
  display: inline-block !important;\r
  font-size: 9px !important;\r
  font-weight: 700 !important;\r
  letter-spacing: .03em !important;\r
  text-transform: uppercase !important;\r
  padding: 1px 6px !important;\r
  border-radius: 5px !important;\r
  margin-right: 5px !important;\r
  background: rgba(79,127,255,0.18) !important;\r
  color: #93b4ff !important;\r
}\r
.tcv-changes-empty {\r
  font-size: 10.5px !important;\r
  color: #7e8ba3 !important;\r
}\r
\r
.tcv-score-item {\r
  display: flex !important;\r
  flex-direction: column !important;\r
  align-items: center !important;\r
  gap: 2px !important;\r
}\r
\r
.tcv-score-num {\r
  font-size: 26px !important;\r
  font-weight: 800 !important;\r
  color: #cbd5e1 !important;\r
  line-height: 1 !important;\r
}\r
.tcv-score-num.tcv-score-after {\r
  color: #4ade80 !important;\r
}\r
\r
.tcv-score-label {\r
  font-size: 10px !important;\r
  font-weight: 600 !important;\r
  color: #64748b !important;\r
  text-transform: uppercase !important;\r
  letter-spacing: 0.05em !important;\r
}\r
\r
.tcv-score-arrow {\r
  font-size: 20px !important;\r
  color: #4f7fff !important;\r
  font-weight: 700 !important;\r
}\r
\r
.tcv-log {\r
  max-height: 220px !important;\r
  overflow-y: auto !important;\r
  border-top: 1px solid rgba(255,255,255,0.07) !important;\r
  padding-top: 10px !important;\r
  scrollbar-width: thin !important;\r
  scrollbar-color: rgba(255,255,255,0.1) transparent !important;\r
}\r
\r
.tcv-log-item {\r
  font-size: 12px !important;\r
  padding: 4px 0 !important;\r
  border-bottom: 1px solid rgba(255,255,255,0.04) !important;\r
  word-break: break-word !important;\r
}\r
.tcv-log-item.tcv-success { color: #86efac !important; }\r
.tcv-log-item.tcv-fail    { color: #fca5a5 !important; }\r
.tcv-log-item.tcv-info    { color: #94a3b8 !important; }\r
\r
.tcv-msg {\r
  font-size: 14px !important;\r
  line-height: 1.5 !important;\r
  color: #94a3b8 !important;\r
  margin-bottom: 14px !important;\r
}\r
\r
.tcv-empty-msg {\r
  font-size: 17px !important;\r
  font-weight: 600 !important;\r
  color: #ffffff !important;\r
  text-align: center !important;\r
}\r
\r
/* Empty base-resume state: a document that shakes to grab attention, then\r
   settles while its "?" badge pulses, on an endless 3.2s loop. */\r
.tcv-empty-state {\r
  display: flex !important;\r
  justify-content: center !important;\r
  padding: 10px 0 6px !important;\r
}\r
\r
.tcv-doc-wrap {\r
  display: inline-block !important;\r
  transform-origin: 50% 60% !important;\r
  animation: tcvDocCycle 3.2s ease-in-out infinite !important;\r
}\r
\r
.tcv-doc-badge {\r
  animation: tcvBadgeCycle 3.2s ease-in-out infinite !important;\r
}\r
\r
@keyframes tcvDocCycle {\r
  0%     { transform: rotate(0deg) translateY(0px); }\r
  2.8%   { transform: rotate(-6deg) translateY(-3px); }\r
  5.6%   { transform: rotate(5deg) translateY(-5px); }\r
  8.4%   { transform: rotate(-4deg) translateY(-3px); }\r
  11.25% { transform: rotate(3deg) translateY(-1px); }\r
  14.1%  { transform: rotate(-2deg) translateY(0px); }\r
  18.75% { transform: rotate(0deg) translateY(0px); }\r
  43.75% { transform: rotate(0deg) translateY(0px); }\r
  71.9%  { transform: rotate(0deg) translateY(-6px); }\r
  100%   { transform: rotate(0deg) translateY(0px); }\r
}\r
\r
@keyframes tcvBadgeCycle {\r
  0%     { transform: scale(1); opacity: 1; }\r
  18.75% { transform: scale(1); opacity: 1; }\r
  28.75% { transform: scale(1.18); opacity: 0.85; }\r
  36.25% { transform: scale(0.94); opacity: 1; }\r
  43.75% { transform: scale(1); opacity: 1; }\r
  100%   { transform: scale(1); opacity: 1; }\r
}\r
\r
.tcv-field-label {\r
  display: block !important;\r
  font-size: 11px !important;\r
  font-weight: 600 !important;\r
  color: #8da3c6 !important;\r
  text-transform: uppercase !important;\r
  letter-spacing: 0.04em !important;\r
  margin: 0 0 5px !important;\r
}\r
\r
.tcv-input {\r
  width: 100% !important;\r
  background: rgba(255,255,255,0.06) !important;\r
  border: 1px solid rgba(255,255,255,0.12) !important;\r
  color: #f1f5f9 !important;\r
  border-radius: 8px !important;\r
  padding: 11px 13px !important;\r
  font-size: 14px !important;\r
  margin-bottom: 10px !important;\r
}\r
.tcv-input:focus { outline: none !important; border-color: #4f7fff !important; }\r
\r
.tcv-error {\r
  font-size: 12px !important;\r
  color: #f87171 !important;\r
  min-height: 15px !important;\r
  margin-top: 6px !important;\r
}\r
\r
.tcv-link {\r
  display: inline-block !important;\r
  color: #93c5fd !important;\r
  text-decoration: underline !important;\r
  font-size: 13px !important;\r
  cursor: pointer !important;\r
}\r
\r
.tcv-job-info {\r
  font-size: 19px !important;\r
  color: #94a3b8 !important;\r
  margin-bottom: 14px !important;\r
  line-height: 1.4 !important;\r
}\r
.tcv-job-info b {\r
  color: #eaf1ff !important;\r
}\r
\r
/* \u2500\u2500 Skill match: a meter, not a line of text \u2500\u2500\r
   The bar's colour carries the verdict so the number doesn't have to. This is the\r
   before-tailor browsing signal; the animated success tick + score card handle the\r
   after-tailor moment. */\r
.tcv-match {\r
  display: flex !important;\r
  align-items: center !important;\r
  gap: 14px !important;\r
  margin-bottom: 14px !important;\r
}\r
.tcv-ring-wrap {\r
  position: relative !important;\r
  flex: 0 0 64px !important;\r
  width: 64px !important;\r
  height: 64px !important;\r
}\r
.tcv-ring { transform: rotate(-90deg) !important; display: block !important; }\r
.tcv-ring-track {\r
  fill: none !important;\r
  stroke: rgba(255,255,255,0.08) !important;\r
  stroke-width: 6 !important;\r
}\r
.tcv-ring-bar {\r
  fill: none !important;\r
  stroke: url(#tcvMatchGradient) !important;\r
  stroke-width: 6 !important;\r
  stroke-linecap: round !important;\r
  /* dashoffset is not !important \u2014 paintMatch() animates it via inline style */\r
  transition: stroke-dashoffset 0.8s cubic-bezier(.22,.61,.36,1), stroke 0.4s ease !important;\r
}\r
.tcv-match-value {\r
  position: absolute !important;\r
  inset: 0 !important;\r
  display: flex !important;\r
  align-items: center !important;\r
  justify-content: center !important;\r
  font-size: 19px !important;\r
  font-weight: 750 !important;\r
  color: #eaf1ff !important;\r
  font-variant-numeric: tabular-nums !important;\r
  line-height: 1 !important;\r
}\r
.tcv-match-text { min-width: 0 !important; }\r
.tcv-match-verdict {\r
  font-size: 15px !important;\r
  font-weight: 700 !important;\r
  color: #eaf1ff !important;\r
}\r
.tcv-match-sub {\r
  margin-top: 2px !important;\r
  font-size: 12.5px !important;\r
  color: #7e8ba3 !important;\r
}\r
/* The ring's colour carries the verdict, so the number does not have to. */\r
.tcv-match.tcv-low  .tcv-ring-bar { stroke: #f87171 !important; }\r
.tcv-match.tcv-mid  .tcv-ring-bar { stroke: #fbbf24 !important; }\r
.tcv-match.tcv-high .tcv-ring-bar { stroke: #34d399 !important; }\r
.tcv-match.tcv-low  .tcv-match-value { color: #fca5a5 !important; }\r
.tcv-match.tcv-mid  .tcv-match-value { color: #fcd34d !important; }\r
.tcv-match.tcv-high .tcv-match-value { color: #86efac !important; }\r
.tcv-match.tcv-na   .tcv-match-value { color: #94a3b8 !important; }\r
\r
.tcv-upgrade-box {\r
  text-align: center !important;\r
  padding: 18px 14px !important;\r
  border-radius: 12px !important;\r
  background: linear-gradient(160deg, rgba(79,127,255,0.14), rgba(124,58,237,0.14)) !important;\r
  border: 1px solid rgba(79,127,255,0.35) !important;\r
}\r
.tcv-upgrade-box .tcv-msg { margin-bottom: 14px !important; }\r
\r
.tcv-btn-link {\r
  display: block !important;\r
  text-align: center !important;\r
  text-decoration: none !important;\r
  box-sizing: border-box !important;\r
}\r
\r
.tcv-retry-link {\r
  display: block !important;\r
  text-align: center !important;\r
  margin-top: 12px !important;\r
  font-size: 12px !important;\r
}\r
\r
/* Where the job description came from, and the way back out of a bad guess. */\r
.tcv-source {\r
  font-size: 10px !important;\r
  color: #64748b !important;\r
  margin: -4px 0 10px !important;\r
}\r
.tcv-source a {\r
  color: #93c5fd !important;\r
  text-decoration: underline !important;\r
  cursor: pointer !important;\r
}\r
\r
/* Manual fallback: the user hands us the job description themselves. */\r
.tcv-textarea {\r
  width: 100% !important;\r
  background: rgba(255,255,255,0.06) !important;\r
  border: 1px solid rgba(255,255,255,0.12) !important;\r
  color: #f1f5f9 !important;\r
  border-radius: 6px !important;\r
  padding: 8px 10px !important;\r
  font-size: 12px !important;\r
  line-height: 1.45 !important;\r
  font-family: inherit !important;\r
  resize: vertical !important;\r
  margin-bottom: 8px !important;\r
  box-sizing: border-box !important;\r
}\r
.tcv-textarea:focus { outline: none !important; border-color: #4f7fff !important; }\r
\r
.tcv-btn-ghost {\r
  background: rgba(255,255,255,0.06) !important;\r
  color: #cbd5e1 !important;\r
  border: 1px solid rgba(255,255,255,0.14) !important;\r
}\r
.tcv-btn-ghost:hover:not(:disabled) { background: rgba(255,255,255,0.11) !important; }\r
\r
/* \u2500\u2500 Application autofill \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\r
   Same conventions as everything above: flat .tcv- classes, !important on\r
   every declaration (host pages on LinkedIn and Indeed reset aggressively),\r
   and the same colour set \u2014 #86efac for good, #fcd34d for review, #60a5fa\r
   for needs-you, #64748b for quiet. */\r
\r
.tcv-af-panel { }\r
\r
.tcv-af-summary {\r
  display: flex !important;\r
  flex-wrap: wrap !important;\r
  gap: 6px !important;\r
  margin-bottom: 12px !important;\r
}\r
.tcv-af-summary-pill {\r
  font-size: 12px !important;\r
  font-weight: 600 !important;\r
  padding: 4px 10px !important;\r
  border-radius: 99px !important;\r
  background: rgba(255,255,255,0.06) !important;\r
  border: 1px solid rgba(255,255,255,0.10) !important;\r
  white-space: nowrap !important;\r
}\r
.tcv-af-summary-pill.tcv-af-ok { color: #86efac !important; border-color: rgba(134,239,172,0.3) !important; }\r
.tcv-af-summary-pill.tcv-af-review { color: #fcd34d !important; border-color: rgba(252,211,77,0.3) !important; }\r
.tcv-af-summary-pill.tcv-af-ask { color: #60a5fa !important; border-color: rgba(96,165,250,0.3) !important; }\r
\r
.tcv-af-group { margin-bottom: 14px !important; }\r
.tcv-af-group-title {\r
  font-size: 11px !important;\r
  font-weight: 700 !important;\r
  letter-spacing: 0.06em !important;\r
  text-transform: uppercase !important;\r
  color: #8da3c6 !important;\r
  margin-bottom: 6px !important;\r
}\r
\r
.tcv-af-row {\r
  padding: 9px 11px !important;\r
  margin-bottom: 6px !important;\r
  border-radius: 10px !important;\r
  background: rgba(255,255,255,0.04) !important;\r
  border: 1px solid rgba(255,255,255,0.07) !important;\r
}\r
.tcv-af-row-head {\r
  display: flex !important;\r
  align-items: center !important;\r
  gap: 7px !important;\r
}\r
.tcv-af-badge {\r
  flex: 0 0 auto !important;\r
  width: 16px !important;\r
  height: 16px !important;\r
  border-radius: 50% !important;\r
  display: inline-flex !important;\r
  align-items: center !important;\r
  justify-content: center !important;\r
  font-size: 10px !important;\r
  font-weight: 700 !important;\r
  line-height: 1 !important;\r
}\r
.tcv-af-badge.tcv-af-ok { background: rgba(134,239,172,0.18) !important; color: #86efac !important; }\r
.tcv-af-badge.tcv-af-review { background: rgba(252,211,77,0.18) !important; color: #fcd34d !important; }\r
.tcv-af-badge.tcv-af-ask { background: rgba(96,165,250,0.18) !important; color: #60a5fa !important; }\r
.tcv-af-badge.tcv-af-unknown { background: rgba(100,116,139,0.20) !important; color: #94a3b8 !important; }\r
\r
.tcv-af-row-label {\r
  flex: 1 1 auto !important;\r
  font-size: 13px !important;\r
  font-weight: 600 !important;\r
  color: #eaf1ff !important;\r
  overflow-wrap: anywhere !important;\r
}\r
.tcv-af-jump {\r
  flex: 0 0 auto !important;\r
  font-size: 11px !important;\r
  color: #93c5fd !important;\r
  text-decoration: underline !important;\r
  cursor: pointer !important;\r
}\r
.tcv-af-row-value {\r
  font-size: 12px !important;\r
  color: #cbd5e1 !important;\r
  margin: 4px 0 0 23px !important;\r
  overflow-wrap: anywhere !important;\r
}\r
.tcv-af-row-src {\r
  font-size: 11px !important;\r
  color: #64748b !important;\r
  margin: 3px 0 0 23px !important;\r
  overflow-wrap: anywhere !important;\r
}\r
\r
.tcv-af-ask-form { margin: 8px 0 0 23px !important; }\r
.tcv-af-ask-input, .tcv-af-ask-select {\r
  width: 100% !important;\r
  padding: 8px 10px !important;\r
  font-size: 13px !important;\r
  font-family: inherit !important;\r
  color: #f1f5f9 !important;\r
  background: rgba(255,255,255,0.06) !important;\r
  border: 1px solid rgba(255,255,255,0.12) !important;\r
  border-radius: 8px !important;\r
  box-sizing: border-box !important;\r
  margin-bottom: 6px !important;\r
}\r
.tcv-af-ask-input:focus, .tcv-af-ask-select:focus {\r
  outline: none !important;\r
  border-color: #4f7fff !important;\r
}\r
.tcv-af-ask-select option { background: #101a30 !important; color: #f1f5f9 !important; }\r
.tcv-af-remember {\r
  display: flex !important;\r
  align-items: center !important;\r
  gap: 6px !important;\r
  font-size: 11px !important;\r
  color: #94a3b8 !important;\r
  margin-bottom: 7px !important;\r
  cursor: pointer !important;\r
}\r
.tcv-af-remember input { accent-color: #4f7fff !important; margin: 0 !important; }\r
.tcv-af-ask-save {\r
  width: auto !important;\r
  padding: 7px 14px !important;\r
  font-size: 12px !important;\r
  margin-bottom: 0 !important;\r
}\r
\r
.tcv-af-note {\r
  font-size: 12px !important;\r
  color: #cbd5e1 !important;\r
  background: rgba(79,127,255,0.10) !important;\r
  border: 1px solid rgba(79,127,255,0.22) !important;\r
  border-radius: 10px !important;\r
  padding: 9px 11px !important;\r
  margin-bottom: 10px !important;\r
  line-height: 1.45 !important;\r
}\r
.tcv-af-note a { color: #93c5fd !important; text-decoration: underline !important; }\r
.tcv-af-note.tcv-af-note-quiet {\r
  background: transparent !important;\r
  border: none !important;\r
  color: #64748b !important;\r
  padding: 4px 0 0 !important;\r
  font-size: 11px !important;\r
}\r
\r
/* \u2500\u2500 Auto-apply banner (running / paused / stopped / done) \u2500\u2500 */\r
.tcv-af-auto {\r
  font-size: 12px !important;\r
  color: #e2e8f0 !important;\r
  background: rgba(79,127,255,0.10) !important;\r
  border: 1px solid rgba(79,127,255,0.30) !important;\r
  border-radius: 10px !important;\r
  padding: 10px 12px !important;\r
  margin-bottom: 10px !important;\r
  line-height: 1.45 !important;\r
}\r
.tcv-af-auto-paused { background: rgba(245,158,11,0.10) !important; border-color: rgba(245,158,11,0.35) !important; }\r
.tcv-af-auto-done { background: rgba(34,197,94,0.10) !important; border-color: rgba(34,197,94,0.35) !important; }\r
.tcv-af-auto-title { font-weight: 700 !important; font-size: 13px !important; margin-bottom: 4px !important; }\r
.tcv-af-auto-msg { color: #cbd5e1 !important; margin-bottom: 6px !important; }\r
.tcv-af-auto-list { margin: 4px 0 8px 16px !important; padding: 0 !important; color: #cbd5e1 !important; }\r
.tcv-af-auto-list li { margin: 2px 0 !important; }\r
.tcv-af-auto-list a { color: #93c5fd !important; text-decoration: underline !important; }\r
.tcv-af-auto-actions { display: flex !important; gap: 8px !important; flex-wrap: wrap !important; }\r
.tcv-af-auto-actions .tcv-btn { flex: 1 1 auto !important; margin-bottom: 0 !important; }\r
\r
/* \u2500\u2500 Apply agent: its step log \u2500\u2500 */\r
.tcv-agent-steps {\r
  list-style: none !important;\r
  margin: 0 0 10px !important;\r
  padding: 0 !important;\r
  font-size: 12px !important;\r
  color: #cbd5e1 !important;\r
}\r
.tcv-agent-steps li {\r
  display: flex !important;\r
  gap: 8px !important;\r
  padding: 4px 0 !important;\r
  border-bottom: 1px solid rgba(148,163,184,0.12) !important;\r
  line-height: 1.4 !important;\r
}\r
.tcv-agent-steps li:last-child { border-bottom: 0 !important; color: #e2e8f0 !important; }\r
.tcv-agent-step-icon { flex: 0 0 16px !important; text-align: center !important; }\r
.tcv-agent-step-why { display: block !important; color: #94a3b8 !important; font-size: 11px !important; }\r
\r
/* \u2500\u2500 Job review form (Tailor tab on a page that only holds the application) \u2500\u2500 */\r
.tcv-review-banner {\r
  padding: 12px 14px !important;\r
  margin: 0 0 16px !important;\r
  border-radius: 12px !important;\r
  text-align: center !important;\r
  font-size: 13.5px !important;\r
  color: #86efac !important;\r
  background: rgba(52,211,153,0.12) !important;\r
  border: 1px solid rgba(52,211,153,0.28) !important;\r
}\r
.tcv-review-banner.tcv-review-warn {\r
  color: #fcd34d !important;\r
  background: rgba(251,191,36,0.10) !important;\r
  border-color: rgba(251,191,36,0.3) !important;\r
}\r
.tcv-review-company {\r
  position: relative !important;\r
}\r
.tcv-review-company img {\r
  position: absolute !important;\r
  left: 10px !important;\r
  top: 9px !important;\r
  width: 24px !important;\r
  height: 24px !important;\r
  border-radius: 5px !important;\r
  object-fit: contain !important;\r
  background: #fff !important;\r
}\r
.tcv-review-company img + .tcv-input {\r
  padding-left: 42px !important;\r
}\r
.tcv-textarea.tcv-review-jd {\r
  min-height: 180px !important;\r
  font-size: 13px !important;\r
  margin-bottom: 4px !important;\r
}\r
\r
/* AI scanning view: sparkle + sliding bar while autofill / auto-apply runs */\r
.tcv-af-scan {\r
  display: flex !important;\r
  flex-direction: column !important;\r
  align-items: center !important;\r
  text-align: center !important;\r
  padding: 48px 12px 28px !important;\r
}\r
.tcv-af-scan-icon {\r
  width: 64px !important;\r
  height: 64px !important;\r
  margin-bottom: 26px !important;\r
  filter: drop-shadow(0 0 14px rgba(99,102,241,0.55)) !important;\r
}\r
.tcv-af-scan-icon svg { width: 64px !important; height: 64px !important; display: block !important; overflow: visible !important; }\r
.tcv-af-scan-big { transform-origin: 34px 36px; animation: tcvScanPulse 1.6s ease-in-out infinite; }\r
.tcv-af-scan-small { transform-origin: 13px 12px; animation: tcvScanPulse 1.6s ease-in-out 0.5s infinite; }\r
@keyframes tcvScanPulse {\r
  0%, 100% { transform: scale(0.82) rotate(0deg); opacity: 0.75; }\r
  50% { transform: scale(1.06) rotate(12deg); opacity: 1; }\r
}\r
.tcv-af-scan-bar {\r
  position: relative !important;\r
  width: 78% !important;\r
  max-width: 300px !important;\r
  height: 4px !important;\r
  border-radius: 4px !important;\r
  background: rgba(148,163,184,0.18) !important;\r
  overflow: hidden !important;\r
  margin-bottom: 26px !important;\r
}\r
.tcv-af-scan-bar::after {\r
  content: "" !important;\r
  position: absolute !important;\r
  top: 0 !important;\r
  bottom: 0 !important;\r
  left: 0 !important;\r
  width: 45% !important;\r
  border-radius: 4px !important;\r
  background: linear-gradient(90deg, #3b82f6, #8b5cf6) !important;\r
  animation: tcvScanSlide 1.5s ease-in-out infinite;\r
}\r
@keyframes tcvScanSlide {\r
  0% { transform: translateX(-105%); }\r
  100% { transform: translateX(230%); }\r
}\r
.tcv-af-scan-title {\r
  font-size: 17px !important;\r
  font-weight: 700 !important;\r
  color: #f1f5f9 !important;\r
  margin-bottom: 6px !important;\r
}\r
.tcv-af-scan-sub {\r
  font-size: 13px !important;\r
  line-height: 1.45 !important;\r
  color: #94a3b8 !important;\r
  max-width: 280px !important;\r
  margin-bottom: 22px !important;\r
}\r
.tcv-af-scan .tcv-btn { width: auto !important; min-width: 180px !important; }\r
@media (prefers-reduced-motion: reduce) {\r
  .tcv-af-scan-big, .tcv-af-scan-small, .tcv-af-scan-bar::after { animation: none !important; }\r
  .tcv-af-scan-bar::after { width: 100% !important; opacity: 0.6 !important; }\r
}\r
\r
/* \u2500\u2500 Results, clean list: one rounded list per group, thin dividers, no box per row \u2500\u2500 */\r
.tcv-af-summary {\r
  display: block !important;\r
  padding: 12px 14px !important;\r
  margin-bottom: 12px !important;\r
  border-radius: 14px !important;\r
  background: rgba(255,255,255,0.035) !important;\r
  border: 1px solid rgba(148,163,184,0.12) !important;\r
}\r
.tcv-af-sum-line {\r
  display: flex !important;\r
  justify-content: space-between !important;\r
  align-items: baseline !important;\r
  font-size: 13px !important;\r
  color: #94a3b8 !important;\r
}\r
.tcv-af-sum-line b { color: #f1f5f9 !important; font-weight: 700 !important; }\r
.tcv-af-sum-pct { font-size: 15px !important; font-weight: 700 !important; color: #f1f5f9 !important; }\r
.tcv-af-sum-bar {\r
  height: 6px !important;\r
  border-radius: 6px !important;\r
  background: rgba(148,163,184,0.16) !important;\r
  overflow: hidden !important;\r
  margin-top: 8px !important;\r
}\r
.tcv-af-sum-bar span {\r
  display: block !important;\r
  height: 100% !important;\r
  border-radius: 6px !important;\r
  background: linear-gradient(90deg, #3b82f6, #8b5cf6) !important;\r
  transition: width 0.5s ease !important;\r
}\r
.tcv-af-sum-rest { display: flex !important; flex-wrap: wrap !important; gap: 4px 12px !important; margin-top: 9px !important; }\r
.tcv-af-sum-rest .tcv-af-summary-pill {\r
  background: none !important;\r
  border: none !important;\r
  padding: 0 !important;\r
  font-size: 11.5px !important;\r
  font-weight: 600 !important;\r
  display: inline-flex !important;\r
  align-items: center !important;\r
  gap: 5px !important;\r
}\r
.tcv-af-sum-rest .tcv-af-summary-pill::before {\r
  content: "" !important;\r
  width: 6px !important;\r
  height: 6px !important;\r
  border-radius: 50% !important;\r
  background: currentColor !important;\r
}\r
\r
/* Autofill again: a quiet secondary action once the page is filled */\r
.tcv-af-panel #tcvAfRerun {\r
  background: transparent !important;\r
  border: 1px solid rgba(148,163,184,0.2) !important;\r
  color: #cbd5e1 !important;\r
  box-shadow: none !important;\r
  font-size: 13px !important;\r
  font-weight: 600 !important;\r
  padding: 9px 12px !important;\r
  margin-bottom: 14px !important;\r
}\r
.tcv-af-panel #tcvAfRerun:hover { border-color: rgba(129,140,248,0.5) !important; color: #fff !important; }\r
\r
.tcv-af-group {\r
  margin-bottom: 12px !important;\r
  border-radius: 14px !important;\r
  background: rgba(255,255,255,0.035) !important;\r
  border: 1px solid rgba(148,163,184,0.12) !important;\r
  overflow: hidden !important;\r
}\r
.tcv-af-group-title {\r
  padding: 10px 14px 8px !important;\r
  margin: 0 !important;\r
  font-size: 11px !important;\r
  color: #7c8db0 !important;\r
}\r
.tcv-af-row {\r
  padding: 9px 14px !important;\r
  margin: 0 !important;\r
  border: none !important;\r
  border-top: 1px solid rgba(148,163,184,0.09) !important;\r
  border-radius: 0 !important;\r
  background: transparent !important;\r
  transition: background 0.15s ease !important;\r
}\r
.tcv-af-row:hover { background: rgba(255,255,255,0.03) !important; }\r
.tcv-af-row-head { gap: 9px !important; }\r
.tcv-af-row-label { font-size: 12px !important; font-weight: 500 !important; color: #94a3b8 !important; }\r
.tcv-af-row-value {\r
  font-size: 13px !important;\r
  font-weight: 600 !important;\r
  color: #f1f5f9 !important;\r
  margin: 2px 0 0 25px !important;\r
}\r
.tcv-af-row-src { margin-left: 25px !important; color: #64748b !important; }\r
.tcv-af-ask-form { margin-left: 25px !important; }\r
/* Filled rows: where the value came from is noise; only Change / Forget stays */\r
.tcv-af-group-ok .tcv-af-row-src:not(.tcv-af-saved):not(.tcv-af-aside) { display: none !important; }\r
.tcv-af-saved { margin-top: 4px !important; }\r
.tcv-af-saved a, .tcv-af-aside a, .tcv-af-change, .tcv-af-forget {\r
  color: #8ab4ff !important;\r
  text-decoration: none !important;\r
  font-weight: 600 !important;\r
  font-size: 11px !important;\r
}\r
.tcv-af-saved a:hover, .tcv-af-aside a:hover { text-decoration: underline !important; }\r
.tcv-af-jump {\r
  opacity: 0 !important;\r
  text-decoration: none !important;\r
  font-weight: 600 !important;\r
  color: #8ab4ff !important;\r
  transition: opacity 0.15s ease !important;\r
}\r
.tcv-af-row:hover .tcv-af-jump, .tcv-af-jump:focus { opacity: 1 !important; }\r
.tcv-af-badge { width: 16px !important; height: 16px !important; font-size: 9px !important; }\r
\r
/* Continue to the next page: pinned to the bottom of the panel */\r
.tcv-af-next-bar {\r
  position: sticky !important;\r
  bottom: 0 !important;\r
  padding: 12px 0 4px !important;\r
  margin-top: 4px !important;\r
  background: linear-gradient(180deg, rgba(15,23,42,0), #0f172a 35%) !important;\r
  z-index: 2 !important;\r
}\r
.tcv-af-next-bar .tcv-btn { margin-bottom: 0 !important; }\r
\r
/* \u2500\u2500 Calmer palette + plane-style main button (same look as the site's "Upload Existing CV") \u2500\u2500 */\r
.tcv-btn.tcv-btn-cta {\r
  position: relative !important;\r
  background: linear-gradient(180deg, #3b82f6, #1d4ed8) !important;\r
  color: #fff !important;\r
  border: 2px solid rgba(0,0,0,0.38) !important;\r
  border-radius: 14px !important;\r
  box-shadow: 0 0 0 1px rgba(255,255,255,0.14), inset 0 1px 0 rgba(255,255,255,0.22), 0 6px 16px rgba(29,78,216,0.28) !important;\r
  text-shadow: 0 1px 1px rgba(0,0,0,0.3) !important;\r
  font-size: 15px !important;\r
  font-weight: 650 !important;\r
  min-height: 50px !important;\r
  gap: 10px !important;\r
  transition: transform 0.2s ease, box-shadow 0.2s ease !important;\r
}\r
.tcv-btn.tcv-btn-cta:hover:not(:disabled) {\r
  opacity: 1 !important;\r
  transform: translateY(-1px) !important;\r
  box-shadow: 0 0 0 2px rgba(255,255,255,0.22), inset 0 1px 0 rgba(255,255,255,0.3), 0 10px 22px rgba(29,78,216,0.4) !important;\r
}\r
.tcv-btn.tcv-btn-cta:active:not(:disabled) { transform: none !important; }\r
.tcv-btn.tcv-btn-cta:disabled { opacity: 0.7 !important; }\r
.tcv-btn.tcv-btn-cta::before {\r
  content: "" !important;\r
  width: 18px !important;\r
  height: 18px !important;\r
  flex: 0 0 18px !important;\r
  background: currentColor !important;\r
  -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M22 2 11 13'/%3E%3Cpath d='M22 2 15 22 11 13 2 9z'/%3E%3C/svg%3E") center / contain no-repeat !important;\r
  mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M22 2 11 13'/%3E%3Cpath d='M22 2 15 22 11 13 2 9z'/%3E%3C/svg%3E") center / contain no-repeat !important;\r
  transform: rotate(-12deg) !important;\r
  transition: transform 0.3s ease !important;\r
}\r
.tcv-btn.tcv-btn-cta:hover:not(:disabled)::before { transform: rotate(30deg) translateX(1px) !important; }\r
.tcv-btn.tcv-btn-cta > span[aria-hidden="true"] { display: none !important; }\r
\r
/* Neutral everywhere else: one accent (the button), greys for the rest */\r
.tcv-af-summary, .tcv-af-group {\r
  background: rgba(255,255,255,0.025) !important;\r
  border-color: rgba(255,255,255,0.07) !important;\r
}\r
.tcv-af-sum-bar span { background: #3b82f6 !important; }\r
.tcv-af-sum-rest .tcv-af-summary-pill,\r
.tcv-af-sum-rest .tcv-af-summary-pill.tcv-af-review,\r
.tcv-af-sum-rest .tcv-af-summary-pill.tcv-af-ask { color: #94a3b8 !important; font-weight: 500 !important; }\r
.tcv-af-sum-rest .tcv-af-summary-pill.tcv-af-review::before { background: #d4a72c !important; }\r
.tcv-af-sum-rest .tcv-af-summary-pill.tcv-af-ask::before { background: #64748b !important; }\r
.tcv-af-badge.tcv-af-ok { background: transparent !important; color: #3b82f6 !important; font-size: 11px !important; }\r
.tcv-af-badge.tcv-af-review { background: transparent !important; color: #d4a72c !important; }\r
.tcv-af-badge.tcv-af-ask, .tcv-af-badge.tcv-af-unknown { background: transparent !important; color: #94a3b8 !important; }\r
.tcv-af-saved a, .tcv-af-aside a, .tcv-af-change, .tcv-af-forget, .tcv-af-jump { color: #94a3b8 !important; }\r
.tcv-af-saved a:hover, .tcv-af-aside a:hover, .tcv-af-jump:hover { color: #e2e8f0 !important; }\r
.tcv-af-panel #tcvAfRerun { border-color: rgba(255,255,255,0.1) !important; color: #94a3b8 !important; }\r
.tcv-af-panel #tcvAfRerun:hover { border-color: rgba(255,255,255,0.22) !important; color: #e2e8f0 !important; }\r
.tcv-af-next-bar { background: linear-gradient(180deg, rgba(11,17,32,0), #0b1120 40%) !important; }\r
/* Scanning view in the same single accent */\r
.tcv-af-scan-bar::after { background: #3b82f6 !important; }\r
.tcv-af-scan-icon { filter: none !important; }\r
\r
/* \u2500\u2500 Flat: no frames around the summary, the re-run action or the groups \u2500\u2500 */\r
.tcv-af-summary {\r
  background: none !important;\r
  border: none !important;\r
  border-radius: 0 !important;\r
  padding: 2px 2px 0 !important;\r
  margin-bottom: 6px !important;\r
}\r
.tcv-af-panel #tcvAfRerun {\r
  display: block !important;\r
  width: auto !important;\r
  min-height: 0 !important;\r
  margin: 0 0 10px auto !important;\r
  padding: 4px 2px !important;\r
  background: none !important;\r
  border: none !important;\r
  box-shadow: none !important;\r
  font-size: 12px !important;\r
  font-weight: 600 !important;\r
  color: #94a3b8 !important;\r
}\r
.tcv-af-panel #tcvAfRerun:hover { color: #e2e8f0 !important; background: none !important; }\r
.tcv-af-group {\r
  background: none !important;\r
  border: none !important;\r
  border-radius: 0 !important;\r
  margin-bottom: 14px !important;\r
}\r
.tcv-af-group-title { padding: 6px 2px 6px !important; }\r
.tcv-af-row { padding: 9px 2px !important; border-top: 1px solid rgba(255,255,255,0.06) !important; }\r
.tcv-af-row:hover { background: none !important; }\r
\r
/* \u2500\u2500 Tabs: flat, underline style \u2500\u2500 */\r
.tcv-tabs {\r
  gap: 0 !important;\r
  padding: 0 !important;\r
  margin: 0 16px 16px !important;\r
  border: none !important;\r
  border-radius: 0 !important;\r
  background: none !important;\r
  border-bottom: 1px solid rgba(255,255,255,0.08) !important;\r
}\r
.tcv-tab {\r
  position: relative !important;\r
  padding: 11px 6px 12px !important;\r
  border-radius: 0 !important;\r
  background: none !important;\r
  box-shadow: none !important;\r
  color: #7f8ba3 !important;\r
  font-size: 13.5px !important;\r
  font-weight: 600 !important;\r
  transition: color 0.2s ease !important;\r
}\r
.tcv-tab svg { opacity: 0.75 !important; transition: opacity 0.2s ease !important; }\r
.tcv-tab::after {\r
  content: "" !important;\r
  position: absolute !important;\r
  left: 18% !important;\r
  right: 18% !important;\r
  bottom: -1px !important;\r
  height: 2px !important;\r
  border-radius: 2px 2px 0 0 !important;\r
  background: #3b82f6 !important;\r
  transform: scaleX(0) !important;\r
  transition: transform 0.25s ease !important;\r
}\r
.tcv-tab:hover:not(:disabled):not(.tcv-active) { background: none !important; color: #cbd5e1 !important; }\r
.tcv-tab.tcv-active {\r
  background: none !important;\r
  box-shadow: none !important;\r
  color: #f8fafc !important;\r
}\r
.tcv-tab.tcv-active svg { opacity: 1 !important; color: #3b82f6 !important; }\r
.tcv-tab.tcv-active::after { transform: scaleX(1) !important; }\r
\r
/* \u2500\u2500 Flat cards: sections divided by hairlines, not boxed \u2500\u2500 */\r
.tcv-card {\r
  background: none !important;\r
  border: none !important;\r
  border-radius: 0 !important;\r
  box-shadow: none !important;\r
  margin: 0 0 4px !important;\r
}\r
.tcv-job-card { padding: 2px 0 0 !important; }\r
.tcv-job-card .tcv-job-main { padding: 4px 0 10px !important; }\r
.tcv-job-foot { border-top: none !important; padding: 0 0 14px !important; font-size: 12px !important; }\r
.tcv-job-foot a { color: #60a5fa !important; }\r
.tcv-resume-card, .tcv-row-card {\r
  padding: 16px 0 !important;\r
  border-top: 1px solid rgba(255,255,255,0.07) !important;\r
  margin-top: 6px !important;\r
}\r
.tcv-row-card { width: 100% !important; }\r
.tcv-row-card:hover:not(:disabled) { border-color: rgba(255,255,255,0.07) !important; }\r
.tcv-row-card:hover:not(:disabled) .tcv-row-title { color: #fff !important; }\r
.tcv-card-head { margin-bottom: 8px !important; font-size: 14px !important; }\r
.tcv-resume-file {\r
  padding: 8px 0 !important;\r
  margin-bottom: 10px !important;\r
  border: none !important;\r
  border-radius: 0 !important;\r
  background: none !important;\r
  color: #cbd5e1 !important;\r
}\r
.tcv-resume-file:hover { border: none !important; color: #fff !important; }\r
.tcv-resume-file:hover .tcv-chev { color: #e2e8f0 !important; }\r
.tcv-job-avatar { box-shadow: none !important; }\r
\r
/* Match ring: keep the SVG at its own size (page CSS was shrinking it) */\r
.tcv-ring-wrap { width: 56px !important; height: 56px !important; flex: 0 0 56px !important; }\r
.tcv-ring { width: 56px !important; height: 56px !important; max-width: none !important; }\r
.tcv-match-value { font-size: 16px !important; }\r
.tcv-match { margin-bottom: 12px !important; }\r
\r
/* Secondary actions: text buttons, no box */\r
.tcv-btn.tcv-btn-outline-accent {\r
  background: none !important;\r
  border: none !important;\r
  box-shadow: none !important;\r
  color: #60a5fa !important;\r
  font-size: 13.5px !important;\r
  font-weight: 600 !important;\r
  padding: 8px 4px !important;\r
  min-height: 0 !important;\r
}\r
.tcv-btn.tcv-btn-outline-accent:hover:not(:disabled) { background: rgba(96,165,250,0.08) !important; color: #93c5fd !important; opacity: 1 !important; }\r
\r
/* \u2500\u2500 Header in the same blue as the rest \u2500\u2500 */\r
.tcv-logo-icon { filter: hue-rotate(-42deg) saturate(1.1) !important; }\r
.tcv-logo {\r
  background: linear-gradient(135deg, #93c5fd, #3b82f6) !important;\r
  -webkit-background-clip: text !important;\r
  background-clip: text !important;\r
}\r
.tcv-account-btn { background: linear-gradient(180deg, #3b82f6, #1d4ed8) !important; }\r
/* Line icons inside text buttons */\r
.tcv-ico { width: 15px !important; height: 15px !important; flex: 0 0 15px !important; vertical-align: -2px !important; margin-right: 6px !important; display: inline-block !important; }\r
.tcv-btn .tcv-ico { stroke: currentColor !important; fill: none !important; }\r
\r
/* Launcher tab: stretches out on hover, drags up/down the right edge */\r
#tailorcv-launcher {\r
  touch-action: none !important;\r
  user-select: none !important;\r
  cursor: grab !important;\r
  transition: width 0.18s ease, box-shadow 0.18s ease !important;\r
  justify-content: flex-start !important;\r
  padding-left: 11px !important;\r
  overflow: hidden !important;\r
}\r
#tailorcv-launcher:hover {\r
  width: 70px !important;\r
  box-shadow: -6px 0 28px rgba(29, 78, 216, 0.35) !important;\r
}\r
#tailorcv-launcher::after {\r
  content: "" !important;\r
  position: absolute !important;\r
  left: 4px !important;\r
  top: 50% !important;\r
  width: 3px !important;\r
  height: 18px !important;\r
  margin-top: -9px !important;\r
  border-radius: 2px !important;\r
  background: rgba(147, 197, 253, 0.45) !important;\r
  opacity: 0 !important;\r
  transition: opacity 0.18s ease !important;\r
}\r
#tailorcv-launcher:hover::after,\r
#tailorcv-launcher.tcv-dragging::after {\r
  opacity: 1 !important;\r
}\r
#tailorcv-launcher.tcv-dragging {\r
  cursor: grabbing !important;\r
  width: 70px !important;\r
  transition: none !important;\r
}\r
\r
/* AI scanning view: a page with a blue line sweeping down it */\r
.tcv-af-doc {\r
  position: relative !important;\r
  display: flex !important;\r
  flex-direction: column !important;\r
  width: 104px !important;\r
  height: 136px !important;\r
  box-sizing: border-box !important;\r
  padding: 16px 12px 12px !important;\r
  margin-bottom: 26px !important;\r
  background: #ffffff !important;\r
  border: 1px solid #e5e7eb !important;\r
  border-radius: 6px !important;\r
  box-shadow: 0 10px 30px rgba(15, 23, 42, 0.35) !important;\r
  overflow: hidden !important;\r
}\r
.tcv-af-doc i {\r
  display: block !important;\r
  height: 4px !important;\r
  border-radius: 2px !important;\r
  background: #e5e7eb !important;\r
  margin-bottom: 4px !important;\r
}\r
.tcv-af-doc .tcv-af-doc-h { width: 42% !important; height: 7px !important; margin-bottom: 10px !important; background: #dbe3ef !important; }\r
.tcv-af-doc .tcv-af-doc-s { width: 46% !important; margin-bottom: 12px !important; }\r
.tcv-af-doc .tcv-af-doc-f { height: 6px !important; margin-bottom: 7px !important; background: #eef1f5 !important; }\r
.tcv-af-doc .tcv-af-doc-b { width: 38% !important; height: 8px !important; margin: auto 0 0 auto !important; background: #e2e8f0 !important; }\r
.tcv-af-doc-scan {\r
  position: absolute !important;\r
  left: 0 !important;\r
  right: 0 !important;\r
  top: 0 !important;\r
  height: 2px !important;\r
  background: #3b82f6 !important;\r
  box-shadow: 0 0 8px rgba(59, 130, 246, 0.8) !important;\r
  animation: tcvDocScan 2.2s ease-in-out infinite alternate;\r
}\r
/* The glow trails the line: above it on the way down, below on the way up. */\r
.tcv-af-doc-scan::before {\r
  content: "" !important;\r
  position: absolute !important;\r
  left: 0 !important;\r
  right: 0 !important;\r
  bottom: 2px !important;\r
  height: 26px !important;\r
  background: linear-gradient(to top, rgba(59, 130, 246, 0.22), rgba(59, 130, 246, 0)) !important;\r
  animation: tcvDocGlow 2.2s ease-in-out infinite alternate;\r
}\r
@keyframes tcvDocScan {\r
  0% { transform: translateY(0); }\r
  100% { transform: translateY(132px); }\r
}\r
@keyframes tcvDocGlow {\r
  0%, 8% { opacity: 0; }\r
  20%, 100% { opacity: 1; }\r
}\r
@media (prefers-reduced-motion: reduce) {\r
  .tcv-af-doc-scan, .tcv-af-doc-scan::before { animation: none !important; }\r
  .tcv-af-doc-scan { transform: translateY(54px) !important; }\r
}\r
\r
/* Launcher: just the icon on the page edge, no dark tab behind it */\r
#tailorcv-launcher,\r
#tailorcv-launcher:hover,\r
#tailorcv-launcher.tcv-dragging {\r
  width: 52px !important;\r
  height: 52px !important;\r
  right: 6px !important;\r
  padding: 0 !important;\r
  justify-content: center !important;\r
  background: transparent !important;\r
  border: none !important;\r
  border-radius: 12px !important;\r
  box-shadow: none !important;\r
  overflow: visible !important;\r
}\r
#tailorcv-launcher::after { display: none !important; }\r
#tailorcv-launcher img {\r
  width: 40px !important;\r
  height: 40px !important;\r
  border-radius: 10px !important;\r
  box-shadow: 0 4px 14px rgba(15, 23, 42, 0.28) !important;\r
  transition: transform 0.18s ease, box-shadow 0.18s ease !important;\r
}\r
#tailorcv-launcher:hover img,\r
#tailorcv-launcher.tcv-dragging img {\r
  transform: translateX(-4px) scale(1.08) !important;\r
  box-shadow: 0 6px 20px rgba(29, 78, 216, 0.4) !important;\r
}\r
#tailorcv-launcher:focus-visible { outline: 2px solid #3b82f6 !important; outline-offset: 2px !important; }\r
`;

  // src/styles.js
  window.__tcvSidebarCss = sidebar_default;
})();
