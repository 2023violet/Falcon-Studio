/** Every firmware parameter by purpose. A value nobody read back stays empty. */
import { fill, h } from '../core/dom.js';
import { getLocale, plain, tx } from '../core/text.js';
import { GROUPS, groupOf, NAMES } from '../data/parameter-names.js';
import { gainsFor } from '../sim/plant.js';

const unitText = (unit) => unit.replaceAll('*', '·').replaceAll('^2', '²').replace(/^C$/, '°C').replace(/^us$/, 'µs').replace(/^ohm$/, 'Ω');

export class Parameters {
  constructor(app) {
    this.app = app;
    this.words = '';
    this.index = h('div', { className: 'index' });
    this.lists = h('div', { className: 'lists' });
    this.node = h('div', { className: 'parameters' }, this.index, this.lists);
  }

  show() {
    const all = this.app.parameters.parameters;
    const words = this.words.trim().toLowerCase();
    const hits = all.filter((p) => !words || `${NAMES[p.name]} ${p.name} ${p.id} ${p.brief}`.toLowerCase().includes(words));
    const groups = GROUPS.map((g) => ({ ...g, name: getLocale() === 'zh' ? g.zh : g.en, list: hits.filter((p) => groupOf(p) === g.id) })).filter((g) => g.list.length);
    fill(this.index,
      h('input', { type: 'text', 'data-key': 'search', placeholder: tx('名称、编号或用途', 'Name, number or purpose'), 'aria-label': tx('查找参数', 'Find a parameter'), value: this.words, oninput: (e) => { this.words = e.target.value; this.show(); } }),
      h('ul', {}, groups.map((g) => h('li', {}, h('button', { 'data-key': `group-${g.id}`, onclick: () => this.lists.querySelector(`#group-${g.id}`).scrollIntoView({ block: 'start' }) }, g.name, h('span', {}, g.list.length))))));
    const { source } = this.app;
    fill(this.lists, source === 'sim' ? this.memory() : null, this.origin(all), groups.length ? groups.map((g) => this.group(g)) : h('p', {}, tx('没有匹配的参数', 'No parameter matches')));
  }

  origin(all) {
    const read = all.filter((p) => p.value !== null).length;
    const { parameters } = this.app;
    return h('p', { className: 'aside' }, tx(
      `板上读回的值，${parameters.readbackDate}。共 ${all.length} 项，读到 ${read} 项，其余没有读。读回时固件有未提交的改动，参数表指纹 ${parameters.fingerprint}。`,
      `Values read back from the board on ${parameters.readbackDate}: ${read} of ${all.length}; the rest were not read. The firmware had uncommitted changes. Parameter table fingerprint ${parameters.fingerprint}.`));
  }

  range(p) {
    if (p.access === 'ro') return tx('只读', 'read only');
    const limit = (v) => (typeof v === 'number' ? plain(v) : v === null ? '' : tx('随其他限值', 'another limit'));
    return `${limit(p.min)} ${tx('到', 'to')} ${limit(p.max)}`;
  }

  group(g) {
    return h('section', {}, h('h2', { id: `group-${g.id}` }, g.name), h('table', {},
      h('colgroup', {}, ['46%', '22%', '22%', '10%'].map((w) => h('col', { style: `width:${w}` }))),
      h('thead', {}, h('tr', {}, [tx('参数', 'Parameter'), tx('读回值', 'Read back'), tx('范围', 'Range'), tx('编号', 'Number')].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, g.list.map((p) => h('tr', {},
        h('td', { title: p.brief }, getLocale() === 'zh' ? NAMES[p.name] : p.brief, h('small', {}, p.name)),
        p.value === null ? h('td', { className: 'unread' }, tx('没有读', 'not read')) : h('td', { className: 'value' }, `${plain(p.value)} ${unitText(p.unit)}`),
        h('td', {}, this.range(p)), h('td', {}, p.id))))));
  }

  /** The few settings the simulated motor really uses: memory beside storage. */
  memory() {
    const { app } = this;
    const { session, config } = app;
    const { stored } = session;
    const gains = (hz) => gainsFor(hz);
    const flag = (v) => (v ? tx('开', 'on') : tx('关', 'off'));
    const rows = [
      ['velocity-kp', plain(gains(config.hz).kp), plain(gains(stored.hz).kp), 'A/(rad/s)'],
      ['velocity-ki', plain(gains(config.hz).ki), plain(gains(stored.hz).ki), 'A/rad'],
      ['iq-limit', plain(config.current), plain(stored.current), 'A'],
      ['cogging-enable', flag(config.cogging), flag(stored.cogging), ''],
      ['encoder-lut-enable', flag(config.encoder), flag(stored.encoder), ''],
    ];
    const names = Object.fromEntries(app.parameters.parameters.map((p) => [p.name, p]));
    const differ = rows.some((r) => r[1] !== r[2]) || ['cogging', 'encoder'].some((k) => session.tables[k] !== stored.tables[k]);
    return h('section', { className: 'memory' }, h('h2', {}, tx('仿真设备', 'Simulated device')),
      h('table', {}, h('thead', {}, h('tr', {}, [tx('参数', 'Parameter'), tx('内存', 'Memory'), tx('已保存', 'Stored')].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', {}, rows.map(([name, now, kept, unit]) => h('tr', {}, h('td', {}, getLocale() === 'zh' ? NAMES[name] : names[name].brief, h('small', {}, name)), h('td', { className: `value ${now === kept ? '' : 'differs'}` }, `${now} ${unit}`), h('td', { className: 'value' }, `${kept} ${unit}`))))),
      h('div', { className: 'row' },
        h('button', { className: 'main', 'data-key': 'save', disabled: session.moving || !differ, onclick: () => session.save(config) }, tx('保存', 'Save')),
        h('button', { 'data-key': 'reboot', disabled: session.moving, onclick: () => session.reboot() }, tx('重启仿真设备', 'Restart the simulated device')),
        h('button', { className: 'quiet', 'data-key': 'edit', onclick: () => app.go('turntable') }, tx('到转台改设置', 'Change settings at the turntable'))));
  }
}
