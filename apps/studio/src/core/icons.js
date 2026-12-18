/** Hand-drawn 24px line icons, 1.5px stroke, round caps. Zero icon-library dependency. */
const P = {
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  chevronRight: '<path d="m9 6 6 6-6 6"/>',
  chevronLeft: '<path d="m15 6-6 6 6 6"/>',
  arrowRight: '<path d="M4 12h15"/><path d="m13 6 6 6-6 6"/>',
  arrowUpRight: '<path d="M7 17 17 7"/><path d="M8 7h9v9"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  check: '<path d="m5 12.5 4.4 4.4L19 6.8"/>',
  checkCircle: '<circle cx="12" cy="12" r="8.5"/><path d="m8 12.3 2.8 2.8 5.3-5.6"/>',
  alert: '<path d="M12 4 21 19.5H3L12 4Z"/><path d="M12 9.5v4.5"/><circle cx="12" cy="16.6" r=".8" fill="currentColor" stroke="none"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5"/><circle cx="12" cy="7.8" r=".8" fill="currentColor" stroke="none"/>',
  lock: '<rect x="5" y="10.5" width="14" height="9.5" rx="1.8"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/><circle cx="12" cy="15.2" r="1.1" fill="currentColor" stroke="none"/>',
  unlock: '<rect x="5" y="10.5" width="14" height="9.5" rx="1.8"/><path d="M8 10.5V8a4 4 0 0 1 7.6-1.7"/>',
  link: '<path d="M10 14.5a4 4 0 0 0 5.7 0l2.8-2.8a4 4 0 0 0-5.7-5.7L11.4 7.4"/><path d="M14 9.5a4 4 0 0 0-5.7 0L5.5 12.3a4 4 0 0 0 5.7 5.7l1.4-1.4"/>',
  plug: '<path d="M9 3v5M15 3v5"/><path d="M6 8h12v3a6 6 0 0 1-12 0V8Z"/><path d="M12 17v4"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  sun: '<circle cx="12" cy="12" r="3.8"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.2 5.2l1.4 1.4M17.4 17.4l1.4 1.4M18.8 5.2l-1.4 1.4M6.6 17.4l-1.4 1.4"/>',
  moon: '<path d="M20 14.2A8.2 8.2 0 0 1 9.8 4 8.5 8.5 0 1 0 20 14.2Z"/>',
  monitor: '<rect x="3.5" y="5" width="17" height="12" rx="1.8"/><path d="M8.5 20h7M12 17v3"/>',
  settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/>',
  sliders: '<path d="M4 7h7M15 7h5M4 17h3M11 17h9"/><circle cx="13" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4" cy="6" r="1" fill="currentColor" stroke="none"/><circle cx="4" cy="12" r="1" fill="currentColor" stroke="none"/><circle cx="4" cy="18" r="1" fill="currentColor" stroke="none"/>',
  book: '<path d="M5 4.5h9.5A2.5 2.5 0 0 1 17 7v12.5H7.5A2.5 2.5 0 0 1 5 17V4.5Z"/><path d="M5 17a2.5 2.5 0 0 1 2.5-2.5H17"/><path d="M8.5 8h5"/>',
  download: '<path d="M12 4v11"/><path d="m7.5 11 4.5 4.5 4.5-4.5"/><path d="M4.5 19.5h15"/>',
  save: '<path d="M5 4.5h11l3 3V19.5H5Z"/><path d="M8.5 4.5v5h7v-5"/><path d="M8 19.5v-6h8v6"/>',
  trash: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.8 12.5h9.4L17.5 7"/><path d="M10 10.5v6M14 10.5v6"/>',
  fileText: '<path d="M6 3.5h8l4 4v13H6Z"/><path d="M14 3.5v4h4"/><path d="M9 12h6M9 15.5h6"/>',
  shield: '<path d="M12 3.5 19 6v5.2c0 4.3-2.8 7.5-7 9.3-4.2-1.8-7-5-7-9.3V6Z"/><path d="m9 12 2.2 2.2 4-4.2"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5"/>',
  external: '<path d="M13 5h6v6"/><path d="M19 5 10.5 13.5"/><path d="M18 14v3.5a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 5 17.5v-10A1.5 1.5 0 0 1 6.5 6H10"/>',
  refresh: '<path d="M19.5 8.5A8.2 8.2 0 0 0 5 7.2L4 9"/><path d="M4 4.5V9h4.5"/><path d="M4.5 15.5A8.2 8.2 0 0 0 19 16.8l1-1.8"/><path d="M20 19.5V15h-4.5"/>',
  more: '<circle cx="5" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.2" fill="currentColor" stroke="none"/>',
  play: '<path d="M8 5.5v13l11-6.5L8 5.5Z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M8.5 5.5v13M15.5 5.5v13" stroke-width="2.4"/>',
  stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="1.2" fill="currentColor" stroke="none"/>',
  record: '<circle cx="12" cy="12" r="6.5"/>',
  recordDot: '<circle cx="12" cy="12" r="5" fill="currentColor" stroke="none"/>',
  capture: '<path d="M4 8.5h3l1.4-2h7.2l1.4 2h3A1.5 1.5 0 0 1 21.5 10v8A1.5 1.5 0 0 1 20 19.5H4A1.5 1.5 0 0 1 2.5 18v-8A1.5 1.5 0 0 1 4 8.5Z"/><circle cx="12" cy="13.5" r="3.4"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.2"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/>',
  wave: '<path d="M2.5 13c2.2 0 2.6-5 5-5s2.8 7 5.2 7 2.8-9 5.3-9 2.3 5 3.5 5"/>',
  activity: '<path d="M2.5 12h4l2.2-6 4.2 12 2.4-8 1.7 2h4.5"/>',
  bolt: '<path d="M13 3 5.5 13.5H11L10 21l7.5-10.5H12L13 3Z"/>',
  gauge: '<path d="M4.5 17.5a8.5 8.5 0 1 1 15 0"/><path d="m12 13 3.5-4"/><circle cx="12" cy="13" r="1.2" fill="currentColor" stroke="none"/>',
  history: '<path d="M4 5v5h5"/><path d="M4.6 10A8.2 8.2 0 1 1 5 15.5"/><path d="M12 7.5V12l3 2"/>',
  keyboard: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6.5 10h.01M10 10h.01M13.5 10h.01M17 10h.01M7.5 14h9"/>',
  spark: '<path d="M12 2.8c.7 4.6 2.8 6.7 7.4 7.4-4.6.7-6.7 2.8-7.4 7.4-.7-4.6-2.8-6.7-7.4-7.4 4.6-.7 6.7-2.8 7.4-7.4Z" fill="currentColor" stroke="none"/><path d="M19 16.2c.3 1.7 1 2.5 2.8 2.8-1.7.3-2.5 1-2.8 2.8-.3-1.7-1-2.5-2.8-2.8 1.7-.3 2.5-1 2.8-2.8Z" fill="currentColor" stroke="none"/>',
  sparkLine: '<path d="M12 3.2c.6 4.2 2.6 6.2 6.8 6.8-4.2.6-6.2 2.6-6.8 6.8-.6-4.2-2.6-6.2-6.8-6.8 4.2-.6 6.2-2.6 6.8-6.8Z"/><path d="M19 16.5v4M17 18.5h4"/>',
  pointer: '<path d="m5 3.8 13 7.1-6.1 1.6-2.5 6.1L5 3.8Z"/>',
  grip: '<circle cx="9" cy="7" r="1" fill="currentColor" stroke="none"/><circle cx="15" cy="7" r="1" fill="currentColor" stroke="none"/><circle cx="9" cy="12" r="1" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1" fill="currentColor" stroke="none"/><circle cx="9" cy="17" r="1" fill="currentColor" stroke="none"/><circle cx="15" cy="17" r="1" fill="currentColor" stroke="none"/>',
  expand: '<path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"/>',
  collapse: '<path d="M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5"/>',
  circleDot: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.6" fill="currentColor" stroke="none"/>',
  filter: '<path d="M4 5h16l-6.2 7.3v5.2l-3.6 1.8v-7L4 5Z"/>',
  terminal: '<path d="m5 7 5 5-5 5M12.5 17H19"/>',
  pulse: '<path d="M3 12h4.3l1.8-5 3.6 10 2.3-5H21"/>',
};

export function icon(name, cls = '') {
  const body = P[name] ?? P.circleDot;
  return `<svg class="ic${cls ? ` ${cls}` : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
}

/** Three swept feathers — the Falcon wing mark. Current color + one ember feather. */
export function brandMark(cls = '') {
  return `<svg class="brandmark${cls ? ` ${cls}` : ''}" viewBox="0 0 28 28" aria-hidden="true" focusable="false">
    <path d="M3.2 23.4 14.1 4.2h6.1L9.3 23.4H3.2Z" fill="currentColor"/>
    <path d="M10.5 24.2 18.4 10h5.2l-7.9 14.2h-5.2Z" fill="currentColor" opacity=".56"/>
    <path d="M17.9 24.2 21.6 17.3h5L22.9 24.2h-5Z" fill="var(--ember)"/>
  </svg>`;
}
