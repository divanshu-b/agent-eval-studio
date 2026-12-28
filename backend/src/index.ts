import { createApp } from './app.js';
import { config } from './config.js';

createApp().listen(config.port, () =>
  console.log(`AgentEval Studio (${config.nodeEnv}) on http://localhost:${config.port}`),
);
