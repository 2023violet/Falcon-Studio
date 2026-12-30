/** Files a person takes along: raw readings with where they came from. */

export function csvOf(record) {
  const { columns, rows, source, device, targets, parameters, gains = ['current-bandwidth', 'current-kp-d', 'current-ki-d', 'current-kp-q', 'current-ki-q', 'velocity-bandwidth', 'velocity-kp', 'velocity-ki', 'position-kp', 'current-limit', 'iq-limit', 'velocity-limit'] } = record;
  const head = [
    `# source,${source?.kind === 'virtual' ? `virtual motor ${source.motor}. Not evidence about hardware` : source?.id ?? 'unknown'}`,
    `# firmware,${device?.firmware ?? 'unknown'}${source?.commit ? `,commit ${source.commit}${source.uncommitted ? ' with uncommitted changes' : ''}` : ''}`,
    `# parameter_table,${device?.parameterTable ?? 'unknown'}`,
    `# started,${new Date(record.at).toISOString()}`,
    `# ended,${record.ending}`,
    `# units,t s; velocity rad/s output; position rad output; iq id and targets A; command in the unit of the mode beside it: A, rad/s or rad; rotor rad`,
    `# commands,${targets.map((t) => t.join(' ')).join('; ')}`,
    ...(parameters ? [`# parameters,${gains.map((name) => `${name} ${parameters[name]}`).join('; ')}`] : []),
    columns.join(','),
  ];
  // The firmware's own fast records follow as blocks of their own: they have another clock and other columns.
  const blocks = [['edge', 'around the step'], ['fast', record.loop === 'current' ? 'around the step' : 'even turn']].filter(([key]) => record[key]).flatMap(([key, what]) => {
    const { periodS, iq, id, codes, at } = record[key];
    return ['', `# fast record,${what},every ${periodS} s${at ? `,command sent about ${at.toFixed(4)} s in` : ''}`, '# units,t s from the start of this record; iq id A; encoder raw 16-bit code', 't,iq,id,encoder', ...iq.map((v, i) => [Number((i * periodS).toFixed(6)), v, id[i], codes[i]].join(','))];
  });
  return `${[...head, ...rows.map((r) => r.map((v) => v ?? '').join(',')), ...blocks].join('\n')}\n`;
}

export function saveFile(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
