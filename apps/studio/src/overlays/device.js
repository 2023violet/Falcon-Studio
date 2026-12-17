import { t } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { esc, fmtNum } from '../core/format.js';
import { outputInfo } from '../ui/parts.js';

function row(labelKey, value, mono = false) {
  return `<div class="dossier-row"><dt>${esc(t(labelKey))}</dt><dd class="${mono ? 'mono' : ''}">${value}</dd></div>`;
}

export function renderDevice(app) {
  const s = app.session;
  const info = outputInfo(s);
  const pendingReconnect = s.pending?.action === 'reconnect';
  const rb = s.readback;
  const storeLoaded = rb[49] ?? s.saveSeq;
  const calRestore = rb[51];
  const preOk = s.effectiveOutput === 'disabled' && s.calibration.state === 'idle' && !s.pending;
  const activeOutput = s.effectiveOutput === 'armed' || s.effectiveOutput === 'running' || s.effectiveOutput === 'calibrating';
  const bandwidthHz = s.config.velocityBandwidthHz ?? rb[108] ?? 0;
  const gainsValue = bandwidthHz > 0
    ? t('device.g.gainsAuto', { bw: fmtNum(bandwidthHz, { decimals: 0 }) })
    : t('device.g.gainsManual');
  const outputReason = s.effectiveOutput === 'fault' ? t('device.pre.fault') : s.effectiveOutput !== 'disabled' ? t('cal.pre.outputFail') : t('cal.busyNow');
  const modeList = ['current', 'velocity', 'position', 'impedance'].map((m) => t(`mode.${m}`)).join(' / ');
  const calSummary = ['baseline', 'inertia', 'encoder', 'cogging'].map((k) => `${t(`cal.step.${k}Code`)} ${t(`cal.status.${s.calStages[k].status}`)}`).join(' · ');
  const copy = `<button type="button" class="btn btn-secondary" data-act="device-copy" data-focus-key="device-copy">${icon('copy')}<span>${esc(t('device.copy'))}</span></button>`;
  const reconnect = `<button type="button" class="btn btn-primary" data-act="device-reconnect" data-focus-key="device-reconnect" ${pendingReconnect ? 'disabled' : ''}>${pendingReconnect ? '<span class="spin"></span>' : icon('refresh')}<span>${esc(pendingReconnect ? t('device.reconnecting') : t('device.reconnect'))}</span></button>`;
  const disconnect = `<button type="button" class="btn btn-outline-danger" data-act="disconnect" data-focus-key="device-disconnect">${icon('plug')}<span>${esc(t('device.disconnect'))}</span></button>`;
  return `
    <div class="overlay-backdrop" data-dismiss="overlay"></div>
    <aside class="sheet device-sheet" role="dialog" aria-modal="true" aria-labelledby="device-title" tabindex="-1" data-overlay-panel>
      <div class="sheet-head">
        <div class="sheet-brand"><span class="device-glyph" aria-hidden="true">${icon('activity')}</span><div><h2 id="device-title" class="sheet-title">${esc(t('device.title'))}</h2><p class="sheet-sub">${esc(t('device.sub'))} · ${esc(t('device.sessionLine', { session: s.connection.sessionId, gen: s.connection.generation }))}</p></div></div>
        <button type="button" class="btn btn-ghost btn-icon" data-act="close-overlay" data-focus-key="device-close" aria-label="${esc(t('device.close'))}">${icon('close')}</button>
      </div>
      <div class="sheet-body device-body">
        <div class="dossier-banner ${info.tone === 'danger' ? 'is-danger' : ''}">
          <span class="state" data-tone="${info.tone}"><i class="led"></i>${esc(info.label)}</span>
          <span class="dossier-banner-desc">${esc(info.desc)}</span>
          ${s.fault ? `<span class="tag tag--danger">${esc(t('bench.faultBits', { bit: s.fault.bit }))}</span>` : ''}
        </div>

        <section class="dossier-section dossier-actions">
          <h3 class="dossier-title">${esc(t('device.actions'))}</h3>
          <div class="dossier-action-row">${reconnect}${disconnect}${copy}</div>
          <p class="dossier-note">${esc(t('device.reconnectNote'))} ${esc(t('device.disconnectNote'))}</p>
          ${pendingReconnect ? `<p class="dossier-pending">${icon('refresh')}<span>${esc(t('toast.reconnectPending'))}</span></p>` : ''}
        </section>

        <section class="dossier-section">
          <h3 class="dossier-title">${esc(t('device.identity'))}</h3>
          <dl class="dossier-list">
            ${row('device.f.source', `<span class="tag tag--ember">${esc(t('device.v.source'))}</span>`)}
            ${row('device.f.firmware', esc(t('device.v.firmware')), true)}
            ${row('device.f.protocol', esc(t('device.v.protocol')), true)}
            ${row('device.f.schema', esc(t('device.v.schema')), true)}
            ${row('device.f.capability', esc(t('device.v.capability')), true)}
            ${row('device.f.algo', esc(t('device.v.algo')), true)}
            ${row('device.f.physical', esc(t('device.v.physical')), true)}
          </dl>
        </section>

        <section class="dossier-section">
          <h3 class="dossier-title">${esc(t('device.gates'))}</h3>
          <div class="gate-layer">
            <span class="gate-eyebrow">${esc(t('device.layer.capability'))}</span>
            <div class="gate-row"><span class="gate-key">${esc(t('device.g.lock'))}</span><span class="gate-val">${icon('lock')}${esc(t('device.g.lockValue'))}</span></div>
          </div>
          <div class="gate-layer">
            <span class="gate-eyebrow">${esc(t('device.layer.state'))}</span>
            <div class="gate-row"><span class="gate-key">${esc(t('device.g.output'))}</span><span class="gate-val"><span class="state" data-tone="${info.tone}"><i class="led"></i>${esc(info.label)}</span> · ${esc(info.desc)}</span></div>
            <div class="gate-row"><span class="gate-key">${esc(t('device.g.sensor'))}</span><span class="gate-val">${icon('checkCircle')}${esc(t('device.g.sensorValue'))}</span></div>
            <div class="gate-row"><span class="gate-key">${esc(t('device.g.commutation'))}</span><span class="gate-val">${icon('checkCircle')}${esc(t('device.g.commutationValue'))}</span></div>
            <div class="gate-row"><span class="gate-key">${esc(t('device.g.adc'))}</span><span class="gate-val">${icon('checkCircle')}${esc(t('device.g.adcValue'))}</span></div>
            <div class="gate-row"><span class="gate-key">${esc(t('device.g.gains'))}</span><span class="gate-val">${icon('checkCircle')}${esc(gainsValue)}</span></div>
          </div>
          <div class="gate-layer">
            <span class="gate-eyebrow">${esc(t('device.layer.pre'))}</span>
            ${activeOutput ? `<div class="gate-row"><span class="gate-key">${esc(t('device.pre.activeKey'))}</span><span class="gate-val">${icon('info')}${esc(t('device.pre.activeValue'))}</span></div>` : `
            <div class="gate-row"><span class="gate-key">${esc(t('cal.pre.output'))}</span><span class="gate-val"${preOk ? '' : ` title="${esc(outputReason)}"`}>${icon(preOk ? 'checkCircle' : 'alert')}${esc(preOk ? t('cal.pre.pass') : t('cal.pre.fail'))}</span></div>
            <div class="gate-row"><span class="gate-key">${esc(t('cal.pre.shaft'))}</span><span class="gate-val">${icon('info')}${esc(t('cal.pre.manualNote'))}</span></div>`}
          </div>
          <div class="gate-extra">
            <div class="gate-row"><span class="gate-key">${esc(t('device.g.ntc'))}</span><span class="gate-val">${esc(t('device.g.ntcValue'))}</span></div>
          </div>
          <p class="dossier-note dossier-note--cap">${icon('info')}<span>${esc(t('device.capNote'))}</span></p>
        </section>

        <section class="dossier-section">
          <h3 class="dossier-title">${esc(t('device.storage'))}</h3>
          <dl class="dossier-list">
            ${row('device.store.state', `<span class="mono">${esc(t('device.store.stateValue', { seq: storeLoaded }))}</span>`)}
            ${row('device.store.tuning', `<span class="mono">${esc(t('device.store.tuningValue', { rev: s.tuningRevision }))}</span>`)}
            ${row('device.store.cal', `<span class="mono">${esc(calRestore === 1 ? t('device.store.calValue') : '—')}</span>`)}
          </dl>
          <div class="dossier-inline ${s.tuningUnsaved || s.calUnsaved ? 'is-warn' : ''}">
            ${s.tuningUnsaved || s.calUnsaved ? `${icon('info')}<span>${esc(s.tuningUnsaved ? t('tune.unsavedRam') : t('cal.unsaved'))}</span>` : `${icon('checkCircle')}<span>${esc(t('tune.storeSeq', { seq: s.saveSeq }))}</span>`}
            ${s.calUnsaved && s.tuningUnsaved ? `${icon('info')}<span>${esc(t('cal.unsaved'))}</span>` : ''}
          </div>
          <p class="dossier-note">${esc(t('device.storageNote'))} · ${esc(calSummary)}</p>
        </section>

        <section class="dossier-section">
          <h3 class="dossier-title">${esc(t('device.transport'))}</h3>
          <dl class="dossier-list">
            ${row('device.f.transport', esc(t('device.v.transport')))}
            ${row('device.f.frame', esc(t('device.v.frame')), true)}
            ${row('device.f.rates', esc(t('device.v.rates')), true)}
            ${row('device.f.stream', esc(t('device.v.stream')), true)}
          </dl>
          <p class="dossier-note">${icon('info')}<span>${esc(t('device.ratesNote'))}</span></p>
        </section>

      </div>
      <div class="sheet-foot"><span class="falcon-foot-text">${icon('lock')}<span>${esc(t('device.mockNote'))}</span></span></div>
    </aside>`;
}
