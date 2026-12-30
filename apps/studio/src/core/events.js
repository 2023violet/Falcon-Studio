/** Story event presentation shared by the Record view, Falcon sheet and exports. */
import { t } from './i18n.js';

export function eventVars(ev) {
  const vars = { ...(ev.titleVars ?? {}), ...(ev.detailVars ?? {}) };
  if (ev.ids?.stageId) vars.stage = t(`cal.step.${ev.ids.stageId}`);
  if (ev.ids?.mode) vars.mode = t(`mode.${ev.ids.mode}`);
  if (ev.ids?.capture != null) vars.name = t('rec.captureName', { n: ev.ids.capture });
  return vars;
}

export function eventText(ev) {
  const vars = eventVars(ev);
  return {
    title: t(ev.titleKey, vars),
    detail: ev.detailKey ? t(ev.detailKey, vars) : '',
  };
}

export function eventKindLabel(kind) {
  return t(`rec.storyKind.${kind}`);
}

export function eventAuthor(ev) {
  if (ev.author === 'operator' || ev.kind === 'motion' || ev.kind === 'config' || ev.kind === 'calibration') return 'operator';
  if (ev.kind === 'falcon') return 'falcon';
  if (ev.kind === 'system' || ev.kind === 'capture') return 'mock';
  return 'device';
}

export function eventAuthorLabel(ev) {
  return t(`rec.eventAuthor.${eventAuthor(ev)}`);
}
