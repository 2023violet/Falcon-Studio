import { t } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { esc } from '../core/format.js';

const THEMES = [
  { id: 'light', icon: 'sun', key: 'settings.light' },
  { id: 'dark', icon: 'moon', key: 'settings.dark' },
  { id: 'system', icon: 'monitor', key: 'settings.system' },
];
const LANGS = [
  { id: 'zh', key: 'settings.zh' },
  { id: 'en', key: 'settings.en' },
];

export function renderSettings(app) {
  const prefs = app.prefs;
  return `
    <div class="overlay-backdrop" data-dismiss="overlay"></div>
    <div class="modal settings-modal" role="dialog" aria-modal="true" aria-labelledby="settings-title" tabindex="-1" data-overlay-panel>
      <div class="modal-head">
        <div><h2 id="settings-title" class="modal-title">${esc(t('settings.title'))}</h2></div>
        <button type="button" class="btn btn-ghost btn-icon" data-act="close-overlay" data-focus-key="settings-close" aria-label="${esc(t('settings.close'))}">${icon('close')}</button>
      </div>
      <div class="settings-body">
        <section class="settings-section">
          <div class="settings-label"><h3>${esc(t('settings.appearance'))}</h3><p>${esc(t('settings.appearanceNote'))}</p></div>
          <div class="seg" role="group" aria-label="${esc(t('settings.appearance'))}">
            ${THEMES.map((x) => `<button type="button" data-act="set-theme" data-theme="${x.id}" data-focus-key="settings-theme-${x.id}" aria-pressed="${prefs.theme === x.id}">${icon(x.icon)}<span>${esc(t(x.key))}</span></button>`).join('')}
          </div>
        </section>
        <section class="settings-section">
          <div class="settings-label"><h3>${esc(t('settings.language'))}</h3><p>${esc(t('settings.languageNote'))}</p></div>
          <div class="seg" role="group" aria-label="${esc(t('settings.language'))}">
            ${LANGS.map((x) => `<button type="button" data-act="set-lang" data-lang="${x.id}" data-focus-key="settings-lang-${x.id}" aria-pressed="${prefs.lang === x.id}">${esc(t(x.key))}</button>`).join('')}
          </div>
        </section>
        <section class="settings-section settings-section--stack">
          <div class="settings-label"><h3>${esc(t('settings.shortcuts'))}</h3></div>
          <ul class="shortcut-list">
            <li><span class="shortcut-key"><kbd>Ctrl</kbd> / <kbd>⌘</kbd> + <kbd>K</kbd></span><span>${esc(t('settings.sc.palette'))}</span></li>
            <li><span class="shortcut-key"><kbd>Esc</kbd></span><span>${esc(t('settings.sc.escape'))}</span></li>
            <li><span class="shortcut-key"><kbd>←</kbd> <kbd>→</kbd> · <kbd>+</kbd> <kbd>−</kbd> · <kbd>P</kbd> · <kbd>Home</kbd></span><span>${esc(t('settings.sc.canvas'))}</span></li>
            <li><span class="shortcut-key"><kbd>Enter</kbd></span><span>${esc(t('settings.sc.enter'))}</span></li>
            <li><span class="shortcut-key"><kbd>STOP</kbd></span><span>${esc(t('settings.stopNote'))}</span></li>
          </ul>
        </section>
        <section class="settings-about">
          <div class="settings-about-mark" aria-hidden="true">${icon('spark')}</div>
          <div>
            <div class="settings-about-head"><h3>${esc(t('settings.about'))}</h3><span class="tag tag--ember">${esc(t('common.preview'))}</span></div>
            <p>${esc(t('settings.aboutBody'))}</p>
            <div class="settings-boundary">
              <h4>${esc(t('settings.boundaryTitle'))}</h4>
              <p>${esc(t('settings.boundaryBody'))}</p>
            </div>
            <div class="settings-source mono">${esc(t('settings.sourceValue'))}</div>
          </div>
        </section>
      </div>
      <div class="modal-foot">
        <span class="modal-foot-note">${icon('spark')}<span>${esc(t('brand.tagline'))}</span></span>
        <button type="button" class="btn btn-secondary" data-act="close-overlay" data-focus-key="settings-done">${esc(t('settings.close'))}</button>
      </div>
    </div>`;
}
