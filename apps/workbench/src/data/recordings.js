/** Decodes data/recordings.json into runs the interface and the tests share. */

const bytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0)).buffer;

export function decode(file) {
  const runs = {};
  for (const [question, list] of Object.entries(file.runs)) {
    runs[question] = list.map((r) => ({
      id: `${question}/${r.row}/${r.speed}`,
      question,
      origin: 'board',
      row: r.row,
      speed: r.speed,
      periodS: r.periodUs * 1e-6,
      codes: new Uint16Array(bytes(r.code)),
      iq: r.iq ? Float32Array.from(new Int16Array(bytes(r.iq)), (v) => v * file.currentUnitA) : null,
      lut: r.lut ? file.luts[r.lut] : null,
      direction: file.direction,
      source: r.source,
      sha256: file.sources[r.source],
      unstable: r.unstable ?? null,
      reading: r.reading,
    }));
  }
  return { runs, luts: file.luts, cogging: file.cogging };
}
