/** Calibrate: six steps in the order they build on each other, each drawn as it really moved. */
import { fill, h, surface } from '../core/dom.js';
import { fit, num, plain, tx } from '../core/text.js';
import { refusalText } from '../core/words.js';
import { from } from '../ui/scope.js';

const PHASES = {
  ADC_ZERO: () => tx('测电流零点，不通电', 'Measuring the current zero, output off'), DRIVE_MODE: () => tx('准备通电', 'Getting ready to drive'), DRIVE_ARM: () => tx('准备通电', 'Getting ready to drive'), DRIVE_START: () => tx('准备通电', 'Getting ready to drive'),
  ALIGN: () => tx('把转子拉到固定角度', 'Pulling the rotor to a fixed angle'), SWEEP: () => tx('慢慢转过去再转回来', 'Turning slowly there and back'), DRIVE_STOP: () => tx('关断', 'Switching off'), APPLY: () => tx('核对并采用结果', 'Checking and adopting the result'),
  RL_D: () => tx('用脉冲测电阻和电感', 'Measuring resistance and inductance with pulses'), RL_Q: () => tx('用脉冲测电阻和电感', 'Measuring resistance and inductance with pulses'), FLUX: () => tx('来回转，测磁链', 'Turning both ways to find the flux'), COAST: () => tx('关断滑行，核对磁链', 'Coasting to check the flux'), TUNE: () => tx('算出并采用控制参数', 'Deriving and adopting the gains'),
  RESTORE: () => tx('恢复原状', 'Putting things back'), INERTIA: () => tx('一直朝一个方向转，忽快忽慢', 'Turning one way all along, faster and slower'),
  ENCODER_MODE: () => tx('准备通电', 'Getting ready to drive'), ENCODER_ARM: () => tx('准备通电', 'Getting ready to drive'), ENCODER_START: () => tx('准备通电', 'Getting ready to drive'), ENCODER_ALIGN: () => tx('把转子拉到固定角度', 'Pulling the rotor to a fixed angle'), ENCODER: () => tx('匀速转一圈再转回来', 'One even turn there and back'), ENCODER_STOP: () => tx('关断', 'Switching off'),
  COGGING_MODE: () => tx('准备通电', 'Getting ready to drive'), COGGING_ARM: () => tx('准备通电', 'Getting ready to drive'), COGGING_START: () => tx('准备通电', 'Getting ready to drive'), COGGING: () => tx('很慢地转一圈再转回来', 'One very slow turn there and back'), COGGING_STOP: () => tx('关断', 'Switching off'),
};
/** The low-speed correction passes through the same device states as the cogging step, but turns far more. */
const FINE = () => tx('朝一个方向转十几圈，再反着转回来', 'Many turns one way, then back again');
const FAILURES = {
  STATE: () => tx('开始时设备的状态不对，或转子没停稳', 'The device was not ready, or the rotor was not still'), ADC: () => tx('电流零点噪声太大', 'The current zero is too noisy'), LIFECYCLE: () => tx('没能通电', 'The output did not switch on'), DRIVE: () => tx('驱动途中中断', 'The drive was interrupted'),
  CURRENT: () => tx('电流达不到要求，检查三相接线', 'The current was not reached. Check the three phases'), SENSOR: () => tx('角度读数不对，检查编码器', 'The angle readings are wrong. Check the encoder'), ROTOR: () => tx('转子没跟着走，检查负载和接线', 'The rotor did not follow. Check load and wiring'), OFFSET: () => tx('零位对不上', 'The zero does not fit'),
  ABORTED: () => tx('被停止', 'Stopped'), TIMEOUT: () => tx('太久没有得到稳定结果', 'No steady result in time'), RL: () => tx('电阻或电感算不出来', 'Resistance or inductance could not be fitted'), FLUX: () => tx('磁链算不出来', 'The flux could not be fitted'), INERTIA: () => tx('惯量算不出来，负载可能太重或太轻', 'The inertia could not be fitted; the load may be too heavy or too light'),
  COGGING: () => tx('正反两圈的结果对不上', 'The two turns disagree'), ENCODER: () => tx('正反两圈的结果对不上', 'The two turns disagree'), LINK: () => tx('连接断了，不知道它是否还在转。请断电', 'The connection was lost and it may still be turning. Cut the power'),
};

/**
 * Which steps have a result in the device. For the two corrections that is the table read back from
 * it: the status numbers beside them start from zero at every power-up. 2 means too small to matter.
 */
export const measured = (v, tables) => ({
  rotor: Boolean(v['commutation-valid']), electrical: v['model-rs'] > 0 && v['model-flux'] > 0, inertia: v['model-inertia'] > 0,
  encoder: Boolean(tables?.encoder) || v['encoder-lut-status'] === 2, cogging: Boolean(tables?.cogging) || v['cogging-status'] === 2,
  'encoder-fine': Boolean(tables?.encoderFine) || v['encoder-fine-status'] === 2,
});

/** The inertia step turns at up to 80 % of the speed limit. The firmware wants 9 s of that allowed, and gives up where it runs out; 13 s has been enough. */
export const inertiaTravel = (v) => Math.min(1000, Math.max(v['inertia-travel'] ?? 0, Math.ceil(13 * 0.8 * v['velocity-limit'])));
/** At this limit the real 2804 was measured, bare. At 30 and below the virtual one is refused: its cogging hides so light a rotor. */
const LIGHT_ROTOR_LIMIT = 50;
/** The speed limit is the person's to raise, so a refusal says what raising it means. */
const tooSlow = (v, result) => result?.view?.failure === 'INERTIA' && result.view.admission === 10 && v['velocity-limit'] < LIGHT_ROTOR_LIMIT;
const turns = (rad) => Math.ceil(rad / (2 * Math.PI));

/** The corrections that have a result but are switched off. */
export const unused = (v) => ['encoder-lut-enable', 'cogging-enable'].filter((name) => !v[name]).length;

export const STEPS = {
  rotor: () => tx('方向、极对数和零位', 'Direction, pole pairs and zero'),
  electrical: () => tx('电阻、电感和磁链', 'Resistance, inductance and flux'),
  inertia: () => tx('转动惯量', 'Inertia'),
  encoder: () => tx('编码器修正', 'Encoder correction'),
  cogging: () => tx('齿槽补偿', 'Cogging compensation'),
  'encoder-fine': () => tx('编码器低速修正', 'Encoder correction at low speed'),
};

const peak = (table) => Math.max(...table.map(Math.abs));
const agreement = (value) => (value > 0 ? [[tx('正反一致', 'agreement'), num(value, 2)]] : []);

export const steps = (v, tables) => [
  {
    id: 'rotor', motion: tx('电机慢慢转一整圈，再转回来，约半分钟。别碰它。', 'The motor turns slowly once round and back again, about half a minute. Leave it alone.'),
    facts: [[tx('极对数', 'pole pairs'), plain(v['pole-pairs'])], [tx('零位', 'zero'), `${num(v['electrical-offset'], 3)} rad`]],
  },
  {
    id: 'electrical', motion: tx('先原地通脉冲，再来回转几圈，最后滑行，几秒钟。', 'Pulses at rest, some turns both ways, then a coast. A few seconds.'),
    facts: [[tx('相电阻', 'resistance'), `${fit(v['model-rs'])} Ω`], [tx('电感 d / q', 'inductance d / q'), `${fit(v['model-ld'] * 1000)} / ${fit(v['model-lq'] * 1000)} mH`], [tx('转矩常数', 'torque constant'), `${fit(v['model-kt'])} N·m/A`]],
  },
  {
    id: 'inertia', motion: tx(`一直朝一个方向转，最多约 ${turns(inertiaTravel(v))} 圈，约 15 秒。转轴必须能一直转，不能有绕线或限位。带着负载做，结果才包含负载。`, `Keeps turning one way, up to about ${turns(inertiaTravel(v))} turns in about 15 seconds. The shaft must turn freely, with no cable or stop. Do it with the load on, or the load is not counted.`),
    facts: [[tx('惯量', 'inertia'), `${plain(v['model-inertia'])} kg·m²`], [tx('速度环比例', 'speed gain'), plain(v['velocity-kp'])]],
  },
  {
    id: 'encoder', motion: tx('匀速转一圈多再转回来，约半分钟。转轴要能一直转 2.3 圈，不被线或限位挡住。', 'A little over one even turn there and back, about half a minute. Needs 2.3 free turns.'),
    facts: tables?.encoder ? [[tx('误差峰值', 'peak error'), `${num(peak(tables.encoder) * 57.2958, 2)}°`], ...agreement(v['encoder-lut-consistency'])] : [[tx('误差', 'error'), tx('太小，不用修正', 'too small to correct')]], curve: tables?.encoder, unit: 57.2958,
  },
  {
    id: 'cogging', motion: tx(`以 ${num(v['cogging-speed'], 2)} rad/s 很慢地转一圈多再转回来，约一分钟。转轴要能一直转 2.3 圈。`, `A little over one turn there and back at only ${num(v['cogging-speed'], 2)} rad/s, about a minute. Needs 2.3 free turns.`),
    facts: tables?.cogging ? [[tx('补偿电流峰值', 'peak current'), `${num(peak(tables.cogging) * 1000, 1)} mA`], ...agreement(v['cogging-consistency'])] : [[tx('齿槽', 'cogging'), tx('太小，不用补偿', 'too small to compensate')]], curve: tables?.cogging, unit: 1000,
  },
  {
    id: 'encoder-fine', motion: tx('朝一个方向连续转约 16 圈，最多 23 圈，再反着转，约半分钟。转轴必须能一直转，不能有绕线或限位。重做第 4 步会清掉这一步的结果。', 'About 16 turns one way, 23 at most, then the other way, about half a minute. The shaft must turn freely, with no cable or stop. Doing step 4 again clears this result.'),
    facts: tables?.encoderFine ? [[tx('误差峰值', 'peak error'), `${num(peak(tables.encoderFine) * 57.2958, 3)}°`]] : [[tx('误差', 'error'), tx('太小，不用修正', 'too small to correct')]], curve: tables?.encoderFine, unit: 57.2958,
  },
].map((step) => ({ ...step, name: STEPS[step.id](), done: measured(v, tables)[step.id] }));

const NEEDS = {
  rotor: () => null,
  electrical: (v) => (v['commutation-valid'] ? null : tx('先做第 1 步', 'Do step 1 first')),
  inertia: (v) => (v['model-flux'] > 0 ? null : tx('先做第 2 步', 'Do step 2 first')),
  encoder: (v) => (v['velocity-kp'] > 0 ? null : tx('先做第 3 步', 'Do step 3 first')),
  cogging: (v) => (v['velocity-kp'] > 0 ? null : tx('先做第 3 步', 'Do step 3 first')),
  'encoder-fine': (v) => (v['velocity-kp'] > 0 ? null : tx('先做第 3 步', 'Do step 3 first')),
};

export class Calibrate {
  constructor(app) {
    this.app = app;
    this.node = h('div', { className: 'page calibrate' });
    this.traces = {};
  }

  show() {
    const { app } = this;
    const s = app.state;
    if (!app.open) {
      fill(this.node, h('h1', {}, tx('标定告诉固件它带的是哪一台电机。', 'Calibration tells the firmware which motor it drives.')), h('div', { className: 'row' }, h('button', { className: 'main', 'data-key': 'fix', onclick: () => app.go('connect') }, tx('先接上电机', 'Connect a motor first'))));
      return;
    }
    const v = app.values;
    const list = steps(v, s.tables);
    const next = list.find((step) => !step.done);
    const c = s.calibration;
    if (c && !this.traces[c.stage]) this.traces[c.stage] = [];
    fill(this.node,
      h('header', { className: 'lead' },
        h('h1', {}, c?.state === 'WAITING' ? tx('等转子停稳，就开始标定。', 'Calibration starts once the rotor rests.') : c?.running ? tx('正在标定，电机会自己转。', 'Calibrating. The motor turns by itself.') : next ? list.filter((x) => x.done).length < 3 ? tx('做完前三步就能运行。', 'After the first three steps it can run.') : tx('已经能运行，后面几步让它转得更匀。', 'It can run now. The later steps make it smoother.') : unused(v) ? tx(`六步都有结果，${unused(v)} 项没在用。`, `All six steps have results, ${unused(v)} not in use.`) : tx('六步都有结果。', 'All six steps have results.')),
        s.status.dirty && !c?.running ? h('div', { className: 'row' }, h('button', { className: next ? '' : 'main', 'data-key': 'save', disabled: app.moving || app.pending.has('save'), onclick: () => app.save() }, tx('保存到设备', 'Save to the device')), h('p', { className: 'aside' }, tx('设备正在用这些结果，但还没有存下，重启就没了。', 'The device uses these results but has not stored them; a restart loses them.'))) : null),
      h('ol', { className: 'steps' }, list.map((step, i) => this.step(step, i, { v, c, s, next }))));
    this.recall(list, c);
    this.canvases = [...this.node.querySelectorAll('canvas[data-stage]')].map((canvas) => ({ canvas, step: list.find((x) => x.id === canvas.dataset.stage) }));
    this.draw();
  }

  step(step, i, { v, c, s, next }) {
    const { app } = this;
    const running = c?.running && c.state !== 'WAITING' && c.stage === step.id;
    const failed = !c?.running && c?.stage === step.id && c.state === 'FAILED';
    const needs = NEEDS[step.id](v);
    const result = s.results[step.id];
    const fault = s.status.faults.length ? refusalText({ reason: 'fault' }) : null;
    const waiting = c?.state === 'WAITING' && c.stage === step.id;
    return h('li', { className: `${running ? 'running' : ''} ${step.done ? 'done' : ''} ${step === next ? 'next' : ''}`, 'aria-current': running ? 'step' : null },
      h('span', { className: 'number' }, i + 1),
      h('div', { className: 'what' }, h('h2', {}, step.name),
        h('p', {}, running ? h('b', {}, (step.id === 'encoder-fine' && c.state === 'COGGING' ? FINE : PHASES[c.state])?.() ?? tx('开始', 'Starting')) : waiting ? tx('等转子停稳', 'Waiting for the rotor to rest') : step.motion),
        failed ? h('p', { className: 'warn' }, tx('没有成功：', 'It failed: '), tooSlow(app.values, result) ? tx(`转得太慢，转子又轻，量不准。能放心转快的话，把转速上限提到 ${LIGHT_ROTOR_LIMIT} rad/s 再做，那时最多转约 ${turns(inertiaTravel({ 'velocity-limit': LIGHT_ROTOR_LIMIT }))} 圈`, `It turned too slowly to measure so light a rotor. If it may safely turn faster, raise the speed limit to ${LIGHT_ROTOR_LIMIT} rad/s and do it again; it then makes up to about ${turns(inertiaTravel({ 'velocity-limit': LIGHT_ROTOR_LIMIT }))} turns`) : FAILURES[c.failure]?.() ?? c.failure, c.failure === 'LINK' ? tx('。', '.') : tx('。之前的结果没有变。', '. Earlier results are unchanged.')) : null,
        failed && tooSlow(app.values, result) ? h('div', { className: 'row' }, h('button', { 'data-key': 'raise', disabled: app.moving, onclick: () => app.go('tune', { draft: { 'velocity-limit': LIGHT_ROTOR_LIMIT } }) }, tx(`去把转速上限改成 ${LIGHT_ROTOR_LIMIT}`, `Go and set the limit to ${LIGHT_ROTOR_LIMIT}`))) : null),
      h('canvas', { 'data-stage': step.id, role: 'img', 'aria-label': step.done && step.curve ? tx('一圈里的修正量', 'Correction over one turn') : tx('这一步里转子走过的路', 'How the rotor moved in this step') }),
      h('dl', { className: 'found' }, step.done ? step.facts.map(([name, value]) => [h('dt', {}, name), h('dd', {}, value)]) : null, result?.ok && step.id === 'rotor' ? this.trust(result.view) : null),
      h('div', { className: 'act' }, running ? null : needs ? h('p', { className: 'aside' }, needs)
        : h('button', { className: step === next ? 'main' : '', 'data-key': `cal-${step.id}`, disabled: app.moving || app.pending.has('calibrate') || Boolean(fault), title: fault, onclick: () => this.begin(step.id) }, step.done ? tx('重做', 'Do again') : tx('开始', 'Start'))));
  }

  trust(view) {
    return [h('dt', {}, tx('拟合误差', 'fit error')), h('dd', {}, `${num(view.residual, 3)} rad`)];
  }

  async begin(stage) {
    this.app.frame.hush();
    // The page has just said how far it will turn; the device is told the same before it starts.
    const travel = inertiaTravel(this.app.values);
    if (stage === 'inertia' && this.app.values['inertia-travel'] < travel && !(await this.app.ask('write', { changes: { 'inertia-travel': travel } })).ok) return;
    this.traces[stage] = [];
    await this.app.ask('calibrate', { stage });
  }

  /** After a reload the path of a finished step comes from its record, when this computer has it. */
  recall(list, c) {
    const { client, state } = this.app;
    for (const { id, done, curve } of list) {
      if (!done || curve || this.traces[id] || (c?.running && c.stage === id)) continue;
      this.traces[id] = [];
      const head = client.records.findLast((r) => r.kind === 'calibration' && r.loop === id && r.ending === 'finished' && r.source?.id === state.source.id);
      if (!head) continue;
      client.record(head.id).then((record) => {
        if (!record || this.traces[id].length) return;
        const col = record.columns.indexOf('rotor');
        this.traces[id] = record.rows.filter((r) => r[col] !== null).map((r) => [r[0], r[col]]);
        this.draw();
      });
    }
  }

  live() {
    const { app } = this;
    const c = app.state?.calibration;
    if (!c?.running) return;
    const col = app.client.columns.rotor;
    const { rows } = app.client;
    const trace = this.traces[c.stage] ??= [];
    for (let i = from(rows, trace.at(-1)?.[0] ?? c.t); i < rows.length; i += 1) if (rows[i][col] !== null && !(rows[i][0] <= trace.at(-1)?.[0])) trace.push([rows[i][0], rows[i][col]]);
    this.draw();
  }

  /** The path the rotor took; afterwards, for the tables, what they correct over one turn. */
  draw() {
    const { colours, state } = this.app;
    for (const { canvas, step } of this.canvases ?? []) {
      if (!canvas.isConnected) continue;
      const running = state.calibration?.running && state.calibration.stage === step.id;
      const curve = !running && step.done && step.curve;
      const points = curve ? step.curve.map((v, i) => [i, v * step.unit]) : this.traces[step.id] ?? [];
      // Narrow pages leave no room for a drawing that has nothing to show.
      canvas.classList.toggle('blank', points.length < 2 && !running);
      const { ctx, width, height } = surface(canvas);
      if (points.length < 2) continue;
      ctx.strokeStyle = colours.line;
      ctx.beginPath();
      ctx.moveTo(0, Math.round(height / 2) + 0.5);
      ctx.lineTo(width, Math.round(height / 2) + 0.5);
      ctx.stroke();
      let low = Infinity;
      let high = -Infinity;
      for (const [, v] of points) { low = Math.min(low, v); high = Math.max(high, v); }
      const middle = curve ? 0 : (low + high) / 2;
      const half = Math.max(curve ? Math.max(-low, high) : (high - low) / 2, 0.05);
      const t0 = points[0][0];
      const t1 = points.at(-1)[0];
      ctx.beginPath();
      points.forEach(([t, v], i) => ctx[i ? 'lineTo' : 'moveTo'](((t - t0) / (t1 - t0)) * (width - 8) + 1, height / 2 - ((v - middle) / half) * (height / 2 - 6)));
      ctx.strokeStyle = running ? colours.ink : colours['ink-3'];
      ctx.lineWidth = 1.5;
      ctx.lineJoin = 'round';
      ctx.stroke();
      if (running) {
        ctx.beginPath();
        ctx.arc(width - 7, height / 2 - ((points.at(-1)[1] - middle) / half) * (height / 2 - 6), 3.5, 0, 7);
        ctx.fillStyle = colours.ink;
        ctx.fill();
      }
    }
  }
}
