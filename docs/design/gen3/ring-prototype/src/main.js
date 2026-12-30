import { App } from './app.js';

const [recordings, parameters] = await Promise.all(['data/recordings.json', 'data/parameters.json'].map(async (path) => {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
}));
new App(document.getElementById('app'), recordings, parameters);
