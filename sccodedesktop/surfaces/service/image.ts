/**
 * An AppImage's start script puts its own folders in front of the paths it was started with, and names itself in the
 * environment. That is for the app; what the service runs for the person, and what outlives the image, gets the
 * environment as the person has it.
 */

const LISTS = ['PATH', 'LD_LIBRARY_PATH', 'XDG_DATA_DIRS', 'GSETTINGS_SCHEMA_DIR'];
const OWN = ['APPDIR', 'APPIMAGE', 'ARGV0', 'OWD', 'APPIMAGE_SILENT_INSTALL', 'APPIMAGE_EXIT_AFTER_INSTALL'];

export function withoutImage(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const image = env['APPDIR'];
  if (image === undefined || image === '') return env;
  const clean: NodeJS.ProcessEnv = { ...env };
  for (const name of OWN) delete clean[name];
  for (const name of LISTS) {
    const kept = (clean[name] ?? '').split(':').filter((place) => place !== '' && place !== image && !place.startsWith(`${image}/`));
    if (kept.length === 0) delete clean[name];
    else clean[name] = kept.join(':');
  }
  return clean;
}
