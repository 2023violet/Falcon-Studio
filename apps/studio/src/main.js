import { App } from './app.js';

// Exposed for the deterministic verification harness and design review tooling.
// It is a preview-only handle; no backend or device bridge is present.
window.__falconStudio = new App();
