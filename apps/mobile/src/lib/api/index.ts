import { getSupabase } from '../supabase';
import { createDemoApi } from './demo-api';
import { createSupabaseApi } from './supabase-api';
import type { VoxApi } from './types';

export * from './types';

let instance: VoxApi | null = null;

export function getApi(): VoxApi {
  if (!instance) {
    const sb = getSupabase();
    instance = sb ? createSupabaseApi(sb) : createDemoApi();
  }
  return instance;
}
