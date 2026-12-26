import { installCommands, registerTools, scheduleStartupCheck } from './lib/runtime.js';
import { installHttpApi } from './lib/http.js';

export const name = 'dsh-downgrade';
export const inject = ['tools'];

export function apply(ctx) {
  registerTools(ctx);
  installCommands(ctx);
  installHttpApi(ctx);
  scheduleStartupCheck(ctx);
}
