import { App } from './app.js';
import { Client } from './client.js';

const load = async (path) => {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
};
const client = new Client();
const [recordings, parameters] = await Promise.all(['data/recordings.json', 'data/parameters.json'].map(load).concat(client.open()));
new App(document.getElementById('app'), client, recordings, parameters);
