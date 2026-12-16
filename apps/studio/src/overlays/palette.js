import { t } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { esc } from '../core/format.js';

const GROUP_LABEL = {
  nav: 'palette.nav',
  actions: 'palette.actions',
  falcon: 'palette.falcon',
  scenarios: 'palette.scenarios',
};

export function renderPalette(app, items, activeIndex) {
  const rows = [];
  let lastGroup = null;
  items.forEach((item, i) => {
    if (item.group !== lastGroup) {
      lastGroup = item.group;
      rows.push(`<div class="palette-group-label" role="presentation"><span class="eyebrow">${esc(t(GROUP_LABEL[item.group] ?? item.group))}</span></div>`);
    }
    rows.push(`<button type="button" class="palette-item ${i === activeIndex ? 'is-active' : ''} ${item.danger ? 'palette-item--danger' : ''}" role="option" aria-selected="${i === activeIndex}" id="palette-item-${i}" data-act="palette-run" data-id="${esc(item.id)}" data-index="${i}" data-focus-key="palette-item-${i}">
      <span class="palette-icon" aria-hidden="true">${icon(item.icon ?? 'chevronRight')}</span>
      <span class="palette-label">${esc(item.label)}</span>
      ${item.hint ? `<span class="palette-hint mono">${esc(item.hint)}</span>` : ''}
    </button>`);
  });
  return `
    <div class="overlay-backdrop" data-dismiss="overlay"></div>
    <div class="palette" role="dialog" aria-modal="true" aria-label="${esc(t('top.commands'))}" data-overlay-panel>
      <div class="palette-input-wrap">
        <span class="palette-search-icon" aria-hidden="true">${icon('search')}</span>
        <input id="palette-input" class="palette-input" type="text" role="combobox" aria-expanded="true" aria-controls="palette-list" aria-activedescendant="${items[activeIndex] ? `palette-item-${activeIndex}` : ''}" placeholder="${esc(t('palette.placeholder'))}" value="${esc(app.ui.paletteQuery)}" data-input="palette-query" data-focus-key="palette-input" autocomplete="off" spellcheck="false">
        <kbd class="palette-kbd">esc</kbd>
      </div>
      <div class="palette-list" id="palette-list" role="listbox" aria-label="${esc(t('top.commands'))}">
        ${items.length ? rows.join('') : `<div class="palette-empty">${icon('search')}<p>${esc(t('palette.empty', { q: app.ui.paletteQuery || '…' }))}</p></div>`}
      </div>
      <div class="palette-foot">
        <span><kbd>↑</kbd><kbd>↓</kbd> ${esc(t('palette.hintMove'))}</span>
        <span><kbd>↵</kbd> ${esc(t('palette.hintRun'))}</span>
        <span><kbd>esc</kbd> ${esc(t('palette.hintClose'))}</span>
        <span class="palette-foot-note">${esc(t('common.mock'))} · ${esc(t('common.preview'))}</span>
      </div>
    </div>`;
}
