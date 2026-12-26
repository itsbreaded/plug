// Use this desktop's embedded runtime without inheriting Node startup overrides.
export function helperEnvironment(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (['NODE_OPTIONS', 'NODE_PATH', 'ELECTRON_RUN_AS_NODE'].includes(key.toUpperCase())) delete env[key];
  }
  env.ELECTRON_RUN_AS_NODE = '1';
  return env;
}
