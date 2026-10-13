import type { ConfigStore } from './config.js';
import type { CredentialStore } from './credentials.js';
import type { EventBus } from './events.js';
import type { HistoryStore } from './history.js';

export interface ServerContext {
  config: ConfigStore;
  creds: CredentialStore;
  bus: EventBus;
  history: HistoryStore;
  port: number;
  sessionToken: string;
}
