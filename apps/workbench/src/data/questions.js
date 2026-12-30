/** The three questions asked of Board1 in December 2026, and what the records answered. */
import { tx } from '../core/text.js';

export const QUESTIONS = [
  {
    id: 'bandwidth',
    rows: ['60', '80', '100', '45'],
    older: ['10', '20', '30'],
    olderNote: () => tx('下面三行是改测速滤波之前的固件测的，不和上面直接比。', 'The three rows below predate the change to the speed filter and do not compare directly with those above.'),
    rowName: (row) => `${row} Hz`,
    title: () => tx('速度环能开到多高？', 'How high can the speed loop go?'),
    answer: () => tx('60 Hz 已存进板子。80 Hz 更圆，但离振荡的 100 Hz 只差 1.25 倍。', '60 Hz is stored on the board. 80 Hz is rounder, but only a factor of 1.25 below 100 Hz, which oscillates.'),
    note: () => tx('2026 年 12 月 16 日。', '16 December 2026.'),
    sentence: (row, speed) => [tx('速度环', 'Speed loop at'), { pick: 'row', value: row }, tx('，以', ', turning at'), { pick: 'speed', value: speed }, tx('转。', '.')],
    start: { row: '60', speed: 3 },
    evidence: 'docs/evidence/2026-12-16-board1-speed-loop-checklist.md',
  },
  {
    id: 'cogging',
    rows: ['off', 'on'],
    rowName: (row) => (row === 'on' ? tx('开', 'on') : tx('关', 'off')),
    title: () => tx('齿槽补偿有用吗？', 'Does cogging compensation work?'),
    answer: () => tx('有用。每圈 7 次的起伏只剩原来的 3% 到 9%。表没有保存，板子重启后不带补偿。', 'Yes. The seven-per-turn swing falls to 3–9 % of what it was. The table was not stored, so a restart loses it.'),
    note: () => tx('2026 年 12 月 19 日，速度环 60 Hz，学习转速 1.5 rad/s。', '19 December 2026, speed loop at 60 Hz, learned at 1.5 rad/s.'),
    sentence: (row, speed) => [tx('齿槽补偿', 'Cogging compensation'), { pick: 'row', value: row }, tx('，以', ', turning at'), { pick: 'speed', value: speed }, tx('转。', '.')],
    start: { row: 'off', speed: 3 },
    evidence: 'docs/evidence/2026-12-19-board1-cal8b-acceptance.md',
  },
  {
    id: 'encoder',
    rows: ['none', 'cal9', 'cal9b'],
    rowName: (row) => ({ none: tx('不修正', 'none'), cal9: tx('扫描一次', 'one sweep'), cal9b: tx('扫描两次', 'two sweeps') }[row]),
    title: () => tx('编码器修正在高速下站得住吗？', 'Does the encoder correction hold at speed?'),
    answer: () => tx('扫描两次的表站得住，180 rad/s 的电流起伏从 188 mA 降到 46 mA。只扫一次的表在 90 rad/s 以下反而更差。', 'The two-sweep table does: q-current ripple at 180 rad/s falls from 188 to 46 mA. The one-sweep table makes things worse up to 90 rad/s.'),
    note: () => tx('2026 年 12 月 18 日至 19 日，速度环 60 Hz。210 rad/s 两个方向都触发跟踪保护，没有记录。', '18–19 December 2026, speed loop at 60 Hz. 210 rad/s tripped the tracking protection both ways and left no record.'),
    sentence: (row, speed) => [tx('编码器修正', 'Encoder correction:'), { pick: 'row', value: row }, tx('，以', ', turning at'), { pick: 'speed', value: speed }, tx('转。', '.')],
    start: { row: 'none', speed: 180 },
    evidence: 'docs/evidence/2026-12-19-board1-cal9-check.md',
  },
];
