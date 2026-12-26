import { installCommands, registerTools, scheduleStartupCheck } from './lib/runtime.js';

export const name = 'dsh-downgrade';
export const inject = ['tools'];

export function apply(ctx) {
  registerTools(ctx);
  installCommands(ctx);
  scheduleStartupCheck(ctx);
}
