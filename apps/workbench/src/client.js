/** The page's only door to the host: intentions out, confirmed state and samples in. */

const KEEP_S = 60;
/** The host says it is alive four times a second. Longer silence means nobody knows what the motor does. */
const SILENCE_MS = 1200;

export class Client {
  constructor() {
    this.page = crypto.randomUUID();
    this.host = 'opening';
    this.state = null;
    this.rows = [];
    this.journal = [];
    this.records = [];
    this.listeners = new Set();
  }

  on(listener) { this.listeners.add(listener); }
  tell(kind, detail) { for (const listener of this.listeners) listener(kind, detail); }

  async open() {
    const [start, journal, records, samples] = await Promise.all(['start', 'journal', 'records', 'samples'].map((name) => fetch(`/api/${name}`).then((r) => r.json())));
    this.start = start;
    this.columns = Object.fromEntries(start.columns.map((name, i) => [name, i]));
    this.journal = journal.journal;
    this.records = records;
    this.rows = samples.rows;
    this.generation = samples.generation;
    this.stream = new EventSource(`/api/events?page=${this.page}`);
    // Refused for good means the host has started anew and does not know this page.
    this.stream.onerror = () => { this.host = this.stream.readyState === EventSource.CLOSED ? 'stranger' : 'lost'; this.tell('host'); };
    setInterval(() => { if (this.host === 'open' && performance.now() - this.aliveAt > SILENCE_MS) { this.host = 'silent'; this.tell('host'); } }, 200);
    const listen = (kind, act) => this.stream.addEventListener(kind, (e) => { const detail = JSON.parse(e.data); this.aliveAt = performance.now(); act(detail); this.tell(kind, detail); });
    listen('beat', () => { if (this.host === 'silent') { this.host = 'open'; this.tell('host'); } });
    listen('state', (state) => {
      this.host = 'open';
      if (state.generation !== this.generation) { this.generation = state.generation; this.rows = []; }
      this.state = state;
    });
    listen('samples', ({ generation, rows }) => {
      if (generation !== this.generation) { this.generation = generation; this.rows = []; }
      this.heardAt = performance.now();
      for (const row of rows) this.rows.push(row);
      const first = this.rows.at(-1)[0] - KEEP_S;
      if (this.rows[0][0] < first - 5) this.rows = this.rows.slice(this.rows.findIndex((r) => r[0] >= first));
    });
    listen('journal', (entry) => { this.journal.push(entry); if (this.journal.length > 600) this.journal.shift(); });
    listen('record', (head) => { this.records.push(head); });
    // The first state decides what the first screen shows. Added last, so it is stored by then.
    await new Promise((done) => { this.stream.addEventListener('state', done, { once: true }); });
  }

  async do(action, args = {}) {
    try {
      const response = await fetch('/api/do', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, args, page: this.page }) });
      return await response.json();
    } catch {
      return { ok: false, reason: 'host-gone' };
    }
  }

  async propose(input) {
    const response = await fetch('/api/propose', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) });
    return response.json();
  }

  async record(id) {
    this.cache ??= new Map();
    if (!this.cache.has(id)) {
      const response = await fetch(`/api/records/${id}`);
      if (!response.ok) return null;
      this.cache.set(id, await response.json());
      if (this.cache.size > 12) this.cache.delete(this.cache.keys().next().value);
    }
    return this.cache.get(id);
  }
}
