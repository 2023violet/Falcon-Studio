import { t, getLang } from '../core/i18n.js';
import { icon, brandMark } from '../core/icons.js';
import { esc } from '../core/format.js';
import { applyTheme, resolveTheme } from '../core/theme.js';

function themeButton(prefs) {
  const resolved = resolveTheme(prefs.theme);
  const label = prefs.theme === 'system' ? t('settings.system') : resolved === 'dark' ? t('settings.dark') : t('settings.light');
  return `<button type="button" class="btn btn-ghost btn-sm connect-pref" data-act="cycle-theme" title="${esc(t('settings.appearance'))}">
    ${icon(prefs.theme === 'system' ? 'monitor' : resolved === 'dark' ? 'moon' : 'sun')}<span>${esc(label)}</span>
  </button>`;
}

export function renderConnect(app) {
  const { prefs } = app;
  const langLabel = getLang() === 'zh' ? 'EN' : '中文';
  return `
    <div class="connect-screen">
      <header class="connect-head">
        <div class="connect-brand">
          ${brandMark('brandmark--connect')}
          <div class="connect-brand-text">
            <span class="brand-word">Falcon Studio</span>
            <span class="brand-sub">${esc(t('brand.tagline'))}</span>
          </div>
        </div>
        <div class="connect-head-actions">
          <span class="tag tag--ember">${esc(t('common.preview'))}</span>
          ${themeButton(prefs)}
          <button type="button" class="btn btn-ghost btn-sm connect-pref" data-act="toggle-lang" title="${esc(t('settings.language'))}">${icon('link')}<span>${esc(langLabel)}</span></button>
        </div>
      </header>

      <main class="connect-main" id="connect-main" tabindex="-1">
        <section class="connect-hero">
          <div class="connect-hero-top">
            <span class="eyebrow connect-hero-eyebrow">${esc(t('connect.eyebrow'))}</span>
            <span class="connect-rule" aria-hidden="true"></span>
          </div>
          <h1 class="connect-title">
            <span>${esc(t('connect.titleA'))}</span>
            <span class="connect-title-accent">${esc(t('connect.titleB'))}</span>
          </h1>
          <p class="connect-sub">${esc(t('connect.sub'))}</p>
          <div class="hero-note">
            <div class="hero-note-mark" aria-hidden="true">${icon('spark')}</div>
            <div class="hero-note-body">
              <div class="eyebrow eyebrow--ember">${esc(t('connect.heroNoteEyebrow'))}</div>
              <p>${esc(t('connect.heroNote'))}</p>
              <div class="hero-note-foot">${esc(t('connect.heroNoteFoot'))}</div>
            </div>
          </div>
          <div class="connect-facts">
            <div class="connect-fact"><b class="mono">122</b><span>${esc(t('connect.fact.params'))}</span></div>
            <div class="connect-fact"><b class="mono">CAL-1…9</b><span>${esc(t('connect.fact.cal'))}</span></div>
            <div class="connect-fact"><b class="mono">UART V1</b><span>${esc(t('connect.fact.proto'))}</span></div>
            <div class="connect-fact"><b class="mono">FOC 2.0.0</b><span>${esc(t('connect.fact.fw'))}</span></div>
          </div>
        </section>

        <section class="connect-sources" aria-label="${esc(t('connect.choose'))}">
          <div class="sources-head">
            <span class="eyebrow">${esc(t('connect.choose'))}</span>
            <span class="sources-head-note">${esc(t('connect.chooseSub'))}</span>
          </div>

          <article class="source-card source-card--primary">
            <div class="source-rail" aria-hidden="true"></div>
            <div class="source-main">
              <div class="source-top">
                <span class="source-mark" aria-hidden="true">${icon('activity')}</span>
                <span class="tag tag--ember">${esc(t('connect.virtual.tag'))}</span>
                <span class="source-code mono">${esc(t('connect.virtual.code'))}</span>
                <span class="source-selected">${icon('check')}</span>
              </div>
              <h2 class="source-name">${esc(t('connect.virtual.name'))}</h2>
              <p class="source-desc">${esc(t('connect.virtual.desc'))}</p>
              <div class="source-foot">
                <span>${icon('lock')} ${esc(t('connect.virtual.foot'))}</span>
                <button type="button" class="btn btn-primary source-enter" data-act="enter" data-focus-key="connect-enter">
                  <span>${esc(t('connect.virtual.action'))}</span>${icon('arrowRight')}
                </button>
              </div>
            </div>
          </article>

          <article class="source-card source-card--muted">
            <div class="source-top">
              <span class="source-mark" aria-hidden="true">${icon('plug')}</span>
              <span class="tag">${esc(t('connect.board.tag'))}</span>
              <span class="source-code mono">${esc(t('connect.board.code'))}</span>
            </div>
            <div class="source-row">
              <div class="source-main">
                <h2 class="source-name">${esc(t('connect.board.name'))}</h2>
                <p class="source-desc">${esc(t('connect.board.desc'))}</p>
                <div class="source-foot source-foot--plain"><span>${icon('lock')} ${esc(t('connect.board.foot'))}</span></div>
              </div>
              <button type="button" class="btn btn-secondary source-disabled" disabled title="${esc(t('connect.boardUnavailable'))}">${esc(t('connect.board.action'))}</button>
            </div>
          </article>

          <article class="source-card source-card--muted">
            <div class="source-top">
              <span class="source-mark" aria-hidden="true">${icon('history')}</span>
              <span class="tag">${esc(t('connect.replay.tag'))}</span>
              <span class="source-code mono">${esc(t('connect.replay.code'))}</span>
            </div>
            <div class="source-row">
              <div class="source-main">
                <h2 class="source-name">${esc(t('connect.replay.name'))}</h2>
                <p class="source-desc">${esc(t('connect.replay.desc'))}</p>
                <div class="source-foot source-foot--plain"><span>${icon('lock')} ${esc(t('connect.replay.foot'))}</span></div>
              </div>
              <button type="button" class="btn btn-secondary" data-act="replay-unavailable" title="${esc(t('connect.replayUnavailable'))}">${esc(t('connect.replay.action'))}</button>
            </div>
          </article>

          <div class="connect-memo">
            <span class="connect-memo-dot" aria-hidden="true"></span>
            <div>
              <b>${esc(t('connect.previewMemo'))}</b>
              <span>${esc(t('connect.previewMemoSub'))}</span>
            </div>
          </div>
          <div class="connect-enter-hint">${icon('keyboard')}<span>${esc(t('connect.enterHint'))}</span></div>
        </section>
      </main>

      <footer class="connect-foot">
        <span>${esc(t('connect.footNote'))}</span>
        <span class="connect-foot-right">${esc(t('settings.sourceValue'))}</span>
      </footer>
    </div>`;
}
