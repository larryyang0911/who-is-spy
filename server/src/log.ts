const level = (process.env.LOG_LEVEL ?? 'info').toLowerCase();
const order = ['debug', 'info', 'warn', 'error', 'silent'];
const enabled = (l: string) => order.indexOf(l) >= order.indexOf(level);

export const log = {
  debug: (...a: unknown[]) => enabled('debug') && console.debug('[debug]', ...a),
  info: (...a: unknown[]) => enabled('info') && console.log('[info]', ...a),
  warn: (...a: unknown[]) => enabled('warn') && console.warn('[warn]', ...a),
  error: (...a: unknown[]) => enabled('error') && console.error('[error]', ...a),
};
