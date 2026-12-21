import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

// Return only format and a broad family hint. Never send personal device names.
export async function macOutput() {
  if (process.platform !== 'darwin') return null;
  try {
    const { stdout } = await run('/usr/sbin/system_profiler', ['SPAudioDataType', '-json'], { timeout: 2000 });
    const device = JSON.parse(stdout).SPAudioDataType.flatMap(group => group._items ?? [])
      .find(item => item.coreaudio_default_audio_output_device === 'spaudio_yes');
    if (!device) return null;
    return {
      rate: device.coreaudio_device_srate,
      channels: device.coreaudio_device_output,
      family: device._name?.match(/AirPods(?: Pro| Max)?/i)?.[0].toLowerCase() ?? null
    };
  } catch {
    return null;
  }
}
