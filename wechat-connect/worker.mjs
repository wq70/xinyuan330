import { DurableObject } from 'cloudflare:workers';
import { ConnectionService } from './service.mjs';
import { page } from './page.mjs';

export class WechatConnection extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.connection = new ConnectionService({
      page, password: env.EPHONE_SETUP_PASSWORD,
      read: () => ctx.storage.get('connection'),
      write: value => value ? ctx.storage.put('connection', value) : ctx.storage.delete('connection'),
      schedule: time => time === null ? ctx.storage.deleteAlarm() : ctx.storage.setAlarm(time)
    });
  }
  fetch(request) { return this.connection.handle(request); }
  alarm() { return this.connection.tick(); }
}

export default {
  fetch(request, env) { return env.CONNECTION.getByName('owner').fetch(request); }
};
