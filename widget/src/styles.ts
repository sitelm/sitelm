export const WIDGET_CSS = `
:host {
  all: initial;
  font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif;
  color: #0F172A;
  font-size: 13px;
  line-height: 1.5;
}
* { box-sizing: border-box; }
.launcher {
  position: fixed; bottom: 20px; right: 20px; z-index: 2147483000;
  width: 54px; height: 54px; border-radius: 999px; border: none;
  color: #fff; cursor: pointer; display: flex; align-items: center; justify-content: center;
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.22); transition: transform .15s ease;
}
.launcher.left { right: auto; left: 20px; }
.launcher:hover { transform: scale(1.05); }
.shell {
  display: flex; flex-direction: column; background: var(--bg, #FFFFFF); color: var(--fg, #0F172A);
  border: 1px solid var(--bd, #D8E0EA); border-radius: 12px; overflow: hidden;
  box-shadow: 0 18px 48px rgba(15, 23, 42, 0.18);
}
.shell.floating {
  position: fixed; bottom: 86px; right: 20px; z-index: 2147483000;
  width: 390px; height: 590px; max-height: calc(100vh - 110px);
}
.shell.floating.left { right: auto; left: 20px; }
.shell.inline { width: 100%; height: 100%; min-height: 360px; box-shadow: none; }
.shell.dark {
  --bg: #161D27; --subtle: #1E2734; --canvas: #0F141B; --fg: #F1F5F9;
  --muted: #8CA0B8; --bd: #283546; --accent-soft: #172540; --accent-bd: #2C4A7C;
  --accent-text: #60A5FA; --ok-bg: #123434; --ok: #2DD4BF;
  --warn-bg: #382A12; --warn: #FBBF24; --err-bg: #3B181E; --err: #F87171;
}
.head {
  padding: 13px 16px; color: #fff; display: flex; align-items: center; justify-content: space-between; gap: 10px;
}
.head-left { display: flex; align-items: center; gap: 10px; min-width: 0; }
.avatar {
  width: 30px; height: 30px; border-radius: 8px; background: rgba(255,255,255,.22);
  display: grid; place-items: center; font-weight: 700; font-size: 14px; flex-shrink: 0;
}
.title { font-weight: 600; font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sub { font-size: 11px; opacity: .88; }
.close-btn { background: transparent; border: none; color: rgba(255,255,255,.88); cursor: pointer; padding: 4px; border-radius: 6px; font-size: 18px; line-height: 1; }
.body { flex: 1; overflow-y: auto; padding: 14px; display: flex; flex-direction: column; gap: 10px; background: var(--bg, #FFFFFF); }
.bubble-bot, .bubble-agent {
  background: var(--subtle, #EEF2F6); color: var(--fg, #0F172A);
  padding: 10px 12px; border-radius: 10px 10px 10px 4px; font-size: 12.5px; white-space: pre-wrap; word-break: break-word;
}
.bubble-agent { background: var(--bg, #FFFFFF); border: 1px solid var(--ok, #0F766E); }
.agent-tag { font-size: 11px; font-weight: 600; color: var(--ok, #0F766E); margin-bottom: 3px; }
.bubble-user {
  align-self: flex-end; color: #fff; padding: 9px 12px; border-radius: 10px 10px 4px 10px;
  max-width: 82%; font-size: 12.5px; white-space: pre-wrap;
}
.cites { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.cite {
  text-decoration: none; font-size: 11px; font-weight: 500;
  color: var(--accent-text, #1D4ED8); background: var(--accent-soft, #EBF2FF);
  border: 1px solid var(--accent-bd, #BFDBFE); padding: 2px 7px; border-radius: 6px;
}
.msg-foot {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  margin-top: 8px; font-size: 11px; color: var(--muted, #64748B);
}
.msg-foot button {
  background: transparent; border: none; color: inherit; cursor: pointer; font-size: 11px; padding: 2px 4px; border-radius: 4px;
}
.msg-foot button.active { color: var(--accent-text, #1D4ED8); font-weight: 600; }
.handoff-link { color: var(--accent-text, #1D4ED8) !important; font-weight: 600; }
.starters { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
.starter {
  background: var(--bg, #FFFFFF); color: var(--fg, #0F172A); border: 1px solid var(--bd, #D8E0EA);
  border-radius: 8px; padding: 6px 10px; font-size: 12px; cursor: pointer; text-align: left;
}
.banner { padding: 8px 12px; font-size: 11.5px; font-weight: 500; border-radius: 8px; }
.banner.ok { background: var(--ok-bg, #E6F7F5); color: var(--ok, #0F766E); }
.banner.warn { background: var(--warn-bg, #FEF3C7); color: var(--warn, #B45309); }
.banner.err { background: var(--err-bg, #FEE2E2); color: var(--err, #B91C1C); }
.lead-box { display: flex; flex-direction: column; gap: 10px; padding: 6px 0; }
.lead-box label { display: block; font-size: 12px; font-weight: 500; margin-bottom: 4px; }
.input {
  width: 100%; padding: 8px 10px; border-radius: 8px; font-size: 12.5px;
  background: var(--canvas, #F8FAFC); color: var(--fg, #0F172A);
  border: 1px solid var(--bd, #D8E0EA); outline: none;
}
.input:focus { border-color: #1D4ED8; box-shadow: 0 0 0 2px rgba(29,78,216,.2); }
.btn-primary {
  border: none; color: #fff; font-weight: 600; font-size: 12.5px; padding: 8px 14px; border-radius: 8px; cursor: pointer;
}
.btn-primary:disabled { opacity: .55; cursor: not-allowed; }
.composer {
  padding: 10px 12px; border-top: 1px solid var(--bd, #E2E8F0); background: var(--bg, #FFFFFF);
}
.comp-row { display: flex; gap: 8px; align-items: center; }
.powered { text-align: center; font-size: 10px; color: var(--muted, #64748B); margin-top: 6px; }
@media (max-width: 640px) {
  .shell.floating {
    inset: 0; width: 100vw; height: 100dvh; max-height: 100dvh; border-radius: 0; border: none;
  }
}
`;
