import { getSupabase } from '../supabase';
import { createDemoApi } from './demo-api';
import { createSupabaseApi } from './supabase-api';
import type { PoddnApi } from './types';

export * from './types';

let instance: PoddnApi | null = null;

export function getApi(): PoddnApi {
  if (!instance) {
    const sb = getSupabase();
    instance = sb ? createSupabaseApi(sb) : createDemoApi();
  }
  return instance;
}
