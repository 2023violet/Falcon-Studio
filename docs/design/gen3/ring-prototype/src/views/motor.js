/** The motor: a section drawing carrying what was measured, and where each number came from. */
import { TAU } from '../core/analysis.js';
import { fill, h, surface } from '../core/dom.js';
import { num, tx } from '../core/text.js';

export class Motor {
  constructor(app) {
    this.app = app;
    this.lit = null;
    this.canvas = h('canvas', { role: 'img' });
    this.caption = h('p');
    this.facts = h('div', { className: 'facts' });
    this.node = h('div', { className: 'motor' }, h('div', { className: 'section' }, this.canvas, this.caption), this.facts);
  }

  tables() {
    const { app } = this;
    if (app.source === 'board') return app.flaws;
    return { cogging: app.session.tables.cogging?.table ?? null, encoder: app.session.tables.encoder?.table ?? null };
  }

  show() {
    const board = this.app.source === 'board';
    this.canvas.setAttribute('aria-label', tx('电机截面示意图，外圈 14 极，中间是齿槽表，里面是编码器误差表', 'Motor section: 14 poles outside, cogging table in the middle, encoder error table inside'));
    fill(this.caption, tx('示意图。磁极数和两条曲线来自记录，曲线高度已放大，互相不成比例。', 'Schematic. The pole count and both curves are from the records; curve heights are enlarged and not to one scale.'));
    fill(this.facts, board ? this.boardFacts() : this.simFacts());
    this.draw();
  }

  live() {
    const { live } = this.app.session;
    if (!live?.learning) return;
    this.angle = live.angle;
    const bar = this.facts.querySelector('.progress i');
    if (bar) bar.style.width = `${live.progress * 100}%`;
    this.draw();
  }

  fact(part, title, value, ...rest) {
    const light = (on) => () => {
      this.lit = on ? part : null;
      for (const node of this.facts.children) node.classList.toggle('lit', on && node.dataset.part === part);
      this.draw();
    };
    const node = h('section', { className: 'fact', onpointerenter: light(true), onpointerleave: light(false) }, h('h2', {}, title), h('p', { className: 'value', style: 'color:var(--ink)' }, value), rest);
    node.dataset.part = part;
    return node;
  }

  boardFacts() {
    const p = (text) => h('p', {}, text);
    const unsaved = h('p', { className: 'unsaved' }, tx('没有保存，板子重启后就没有了', 'Not stored; lost when the board restarts'));
    return [
      this.fact('cogging', tx('齿槽力矩', 'Cogging torque'), tx('峰值 26.7 mA，有效值 10.4 mA', '26.7 mA peak, 10.4 mA RMS'),
        p(tx('折算成抵消它要的 q 轴电流。2026 年 12 月 19 日以 1.5 rad/s 学到，正反两次一致性 0.975，另测得摩擦 30.5 mA。', 'As the q-current that cancels it. Learned at 1.5 rad/s on 19 December 2026; both directions agree to 0.975. Friction measured 30.5 mA.')),
        p(tx('学习时电机慢转约 4 圈，用了 37 秒。', 'Learning turns the motor slowly for about 4 turns, 37 s.')), unsaved),
      this.fact('encoder', tx('编码器误差', 'Encoder error'), tx('峰值 0.0403 rad，约 2.3°', '0.0403 rad peak, about 2.3°'),
        p(tx('2026 年 12 月 19 日用 0.5 A 和 0.25 A 各扫一次，一致性 0.994。', 'Swept at 0.5 A and again at 0.25 A on 19 December 2026; the sweeps agree to 0.994.')), unsaved.cloneNode(true)),
      this.fact('poles', tx('极对数', 'Pole pairs'), '7', p(tx('2026 年 12 月 13 日测了三次，三次相同。每次正反各转一整圈，约 28 秒。', 'Measured three times on 13 December 2026 with the same result. Each run turns once each way, about 28 s.'))),
      this.fact('winding', tx('绕组', 'Windings'), tx('3.255 Ω，d 轴 0.897 mH，q 轴 0.967 mH', '3.255 Ω, Ld 0.897 mH, Lq 0.967 mH'), p(tx('相电阻和电感。测量时转子几乎不动。', 'Phase resistance and inductance. The rotor barely moves while measuring.'))),
      this.fact('poles', tx('磁链', 'Flux linkage'), '3.411 mWb', p(tx('测量时以约 200 rpm 转动。', 'Measured turning at about 200 rpm.'))),
      this.fact('rotor', tx('转动惯量与阻尼', 'Inertia and damping'), '1.531×10⁻⁶ kg·m², 2.11×10⁻⁴ N·m·s/rad', p(tx('裸转子的值。装上负载后要重新测，速度环增益也要重算。', 'For the bare rotor. With a load, measure again and recompute the speed-loop gains.'))),
    ];
  }

  simFacts() {
    const { app } = this;
    const { session } = app;
    const { tables, stored } = session;
    const p = (text) => h('p', {}, text);
    const busy = session.live?.learning;
    const learn = (kind, title, motion, verb) => {
      const table = tables[kind];
      const digits = kind === 'cogging' ? (v) => `${num(v * 1000, 1)} mA` : (v) => `${num(v, 4)} rad`;
      return this.fact(kind, title, table ? tx(`峰值 ${digits(table.peak)}`, `${digits(table.peak)} peak`) : tx('还没学', 'Not learned yet'), p(motion),
        table ? h('p', { className: stored.tables[kind] === table ? '' : 'unsaved' }, stored.tables[kind] === table ? tx('已保存', 'Stored') : tx('只在内存里，重启就没有了', 'In memory only; a restart loses it')) : null,
        busy === kind ? h('div', { className: 'progress', role: 'progressbar', 'aria-label': title }, h('i', { style: `width:${session.live.progress * 100}%` }))
          : h('div', { className: 'row' }, h('button', { className: table ? '' : 'main', 'data-key': `learn-${kind}`, disabled: session.state !== 'idle', onclick: () => app.learn(kind) }, table ? tx('重新学', 'Learn again') : verb)));
    };
    const pending = ['cogging', 'encoder'].some((k) => tables[k] !== stored.tables[k]);
    return [
      learn('cogging', tx('齿槽力矩', 'Cogging torque'), tx('学习时仿真电机以 1.5 rad/s 正反慢转。完成后转台上可以打开齿槽补偿。', 'Learning turns the simulated motor slowly both ways at 1.5 rad/s. Afterwards compensation can be switched on at the turntable.'), tx('学习齿槽表', 'Learn the cogging table')),
      learn('encoder', tx('编码器误差', 'Encoder error'), tx('扫描时仿真电机不经速度环，用两档电流各拖着转子转。完成后转台上可以打开编码器修正。', 'The sweep drags the rotor round without the speed loop, at two currents. Afterwards the correction can be switched on at the turntable.'), tx('扫描编码器', 'Sweep the encoder')),
      h('section', { className: 'fact' }, h('h2', {}, tx('存储', 'Storage')), p(pending ? tx('内存里有没保存的表。', 'Memory holds tables that are not stored.') : tx('内存和存储里的表一致。', 'Memory and storage hold the same tables.')),
        h('div', { className: 'row' }, h('button', { 'data-key': 'save', disabled: session.moving || !pending, onclick: () => session.save(app.config) }, tx('保存', 'Save')), h('button', { 'data-key': 'reboot', disabled: session.moving, onclick: () => session.reboot() }, tx('重启仿真设备', 'Restart the simulated device')))),
      h('section', { className: 'fact' }, h('h2', {}, tx('这台仿真电机', 'This simulated motor')), p(tx('用板上量到的电阻、磁链、惯量和两张误差表搭成。对照 48 条实板记录，它的转速标准差是实板的 0.5 到 1.9 倍。它振荡得比实板晚，不能用来定实物的带宽。', 'Built from the resistance, flux, inertia and both error tables measured on the board. Against 48 board records its speed deviation is 0.5 to 1.9 times the board’s. It starts to oscillate later than the board does, so do not choose a real motor’s bandwidth from it.'))),
    ];
  }

  draw() {
    const { ctx, width, height } = surface(this.canvas);
    const { colours } = this.app;
    const cx = width / 2;
    const cy = height / 2;
    const R = Math.min(width, height) / 2 - 8;
    const on = (part) => (this.lit === null || this.app.session.live?.learning || this.lit === part ? 1 : 0.28);
    const ring = (r, fillStyle, stroke = colours.line) => {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, TAU);
      if (fillStyle) { ctx.fillStyle = fillStyle; ctx.fill(); }
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1;
      ctx.stroke();
    };
    ring(R, colours.band, colours['ink-3']);
    // Fourteen poles, alternating, on the rotor.
    const turn = this.app.session.live?.learning ? this.angle ?? 0 : 0;
    ctx.globalAlpha = on('poles');
    for (let i = 0; i < 14; i += 1) {
      const from = turn + ((i + 0.06) / 14) * TAU - Math.PI / 2;
      const to = turn + ((i + 0.94) / 14) * TAU - Math.PI / 2;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.965, from, to);
      ctx.arc(cx, cy, R * 0.86, to, from, true);
      ctx.closePath();
      ctx.fillStyle = i % 2 ? colours['ink-3'] : colours.ink;
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ring(R * 0.84, colours.plate, colours.line);
    const { cogging, encoder } = this.tables();
    const wave = (table, middle, gain, part) => {
      ctx.globalAlpha = on(part);
      ctx.beginPath();
      ctx.arc(cx, cy, middle, 0, TAU);
      ctx.strokeStyle = colours['ink-3'];
      ctx.setLineDash(table ? [] : [3, 5]);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);
      if (table) {
        const top = peak(table);
        const trace = (sign) => {
          ctx.beginPath();
          for (let i = 0; i <= 720; i += 1) {
            const at = (i / 720) * table.length - 0.5 + table.length;
            const low = Math.floor(at);
            const v = (table[low % table.length] * (1 - at + low) + table[(low + 1) % table.length] * (at - low)) / top;
            const kept = sign > 0 ? Math.max(0, v) : Math.min(0, v);
            const t = (i / 720) * TAU;
            const r = middle + kept * gain;
            ctx.lineTo(cx + r * Math.sin(t), cy - r * Math.cos(t));
          }
          ctx.arc(cx, cy, middle, -Math.PI / 2, Math.PI * 1.5);
          ctx.fillStyle = colours['ink-2'];
          ctx.fill('evenodd');
        };
        trace(1);
        trace(-1);
      }
      ctx.globalAlpha = 1;
    };
    wave(cogging, R * 0.67, R * 0.125, 'cogging');
    ring(R * 0.49, null);
    wave(encoder, R * 0.34, R * 0.09, 'encoder');
    ctx.globalAlpha = on('rotor');
    ring(R * 0.16, this.app.colours.band, colours['ink-3']);
    ctx.globalAlpha = 1;
    ctx.font = '13px Falcon, "Microsoft YaHei UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = colours['ink-2'];
    ctx.fillText(tx('齿槽力矩', 'Cogging torque'), cx, cy - R * 0.515);
    ctx.fillText(tx('编码器误差', 'Encoder error'), cx, cy - R * 0.205);
  }
}

const peak = (table) => table.reduce((top, v) => Math.max(top, Math.abs(v)), 1e-9);
