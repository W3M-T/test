import { serverEnv } from '../env';
import { getDeviceStore } from '../store';
import type { DeviceDeps } from './handlers';

export function deviceDeps(): DeviceDeps {
  return { store: getDeviceStore(), siteUrl: serverEnv().siteUrl };
}
