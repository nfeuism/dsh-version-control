import { installCommands, migrateLegacyState, registerTools, resolvePaths, scheduleStartupCheck } from './lib/runtime.js';
import { installHttpApi } from './lib/http.js';

export const name = 'dsh-version-control';
export const inject = ['tools'];

export function apply(ctx) {
  try {
    migrateLegacyState(resolvePaths());
  } catch {
    /* the old state directory simply stays where it is */
  }
  registerTools(ctx);
  installCommands(ctx);
  installHttpApi(ctx);
  scheduleStartupCheck(ctx);
}
