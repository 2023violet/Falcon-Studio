/** Exports: raw readings with where they came from, and the findings computed from them. */

const SCOPE = {
  board: 'Recorded on Board1 with a bare 2804 rotor at 12 V. Unloaded.',
  sim: 'Simulated. Not evidence about a physical motor.',
};

export function csv(run, a) {
  const head = [
    `# source,${run.origin === 'board' ? 'Board1 record' : 'simulation'}`,
    `# scope,${SCOPE[run.origin]}`,
    ...(run.source ? [`# file,${run.source}`, `# sha256,${run.sha256}`] : [`# settings,${JSON.stringify(run.config).replaceAll(',', ';')}`]),
    `# command_rad_s,${run.speed}`,
    `# encoder_table,${run.lut ? 'applied to angle_rad; raw_code is before correction' : 'none'}`,
    `time_s,raw_code,angle_rad${run.iq ? ',iq_a' : ''}`,
  ];
  const rows = Array.from(run.codes, (code, i) => `${(i * run.periodS).toFixed(6)},${code},${(a.theta[i] - a.theta[0]).toFixed(6)}${run.iq ? `,${run.iq[i].toFixed(5)}` : ''}`);
  return `${[...head, ...rows].join('\n')}\n`;
}

export function findings(run, a, diagnosis) {
  return {
    schema: 'falcon.findings/1',
    source: run.origin === 'board' ? { kind: 'board', file: run.source, sha256: run.sha256 } : { kind: 'simulation', config: run.config },
    scope: SCOPE[run.origin],
    command_rad_s: run.speed,
    samples: run.codes.length,
    sample_period_s: run.periodS,
    turns: a.turns,
    method: {
      speed: `least-squares slope over ${a.span + 1} readings (tune_run.py figures)`,
      allowance: 'standard deviation at most 5 % of the command, never below 0.1 rad/s',
      orders: `angle error fitted with orders 1 to ${a.finest} of the rotor angle`,
    },
    result: { mean_rad_s: a.figures.mean, std_rad_s: a.figures.std, allowed_rad_s: a.limit, met: a.round, standing_share: a.figures.stopped, iq_ripple_a: a.iqRipple },
    orders: diagnosis.list.map((o) => ({ per_turn: o.k, speed_swing_rad_s: o.swing, angle_rad: o.amplitude, likely: o.cause })),
  };
}

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const nameOf = (run) => `falcon-${run.origin}-${run.id.replaceAll('/', '-')}`;

export const exportCsv = (app) => download(`${nameOf(app.current)}.csv`, csv(app.current, app.analysis(app.current)), 'text/csv');
export const exportEvidence = (app) => download(`${nameOf(app.current)}.json`, JSON.stringify(findings(app.current, app.analysis(app.current), app.diagnosis(app.current)), null, 2), 'application/json');
