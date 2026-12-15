// The Email style page's data: the saved styles (get/save/activate/reset_email_style RPCs,
// supabase/migrations/20261215070000_email_style_versions.sql) and the AI that rewrites the
// sample (wizard-ai's `style` action).
import { useQuery } from '@tanstack/react-query';
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { queryClient } from '../lib/queryClient';
import { callWizardAi, type AiResult } from './useWizardAi';
import { pickFields, type SampleKind, type StyleFields, type StyleResult, type StyleVersion } from '../lib/emailStyle';

export interface EmailStyleState {
  canEdit: boolean;
  active: (StyleFields & { id: string; version: number }) | null;
  versions: StyleVersion[];
}

export const emailStyleKey = (clientId: string) => ['email-style', clientId] as const;

export async function fetchEmailStyle(clientId: string, client: SupabaseClient = supabase): Promise<EmailStyleState> {
  const { data, error } = await client.rpc('get_email_style', { p_client_id: clientId });
  if (error) throw new Error(error.message);
  if (!data?.ok) throw new Error(String(data?.error ?? 'not_permitted'));
  const row = data.active as (Partial<StyleFields> & { id: string; version: number }) | null;
  return {
    canEdit: data.can_edit === true,
    active: row ? { ...pickFields(row)!, id: row.id, version: row.version } : null,
    versions: (data.versions ?? []) as StyleVersion[],
  };
}

export function useEmailStyle(clientId: string, client: SupabaseClient = supabase) {
  return useQuery({
    queryKey: emailStyleKey(clientId),
    queryFn: () => fetchEmailStyle(clientId, client),
    enabled: !!clientId && clientId !== '__preview__',
    staleTime: 60 * 1000,
  });
}

async function rpcOk(client: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data, error } = await client.rpc(fn, args);
  if (error) return { ok: false, error: error.message };
  if (!data?.ok) return { ok: false, error: String(data?.error ?? 'unknown') };
  return { ok: true };
}

/** Saves the style as a new version and makes it the one every new email uses. */
export async function saveEmailStyle(clientId: string, style: StyleFields, client: SupabaseClient = supabase) {
  const res = await rpcOk(client, 'save_email_style', { p_client_id: clientId, p_style: style });
  if (res.ok) await queryClient.invalidateQueries({ queryKey: emailStyleKey(clientId) });
  return res;
}

/** Makes an earlier saved version the active one again. */
export async function activateEmailStyle(clientId: string, versionId: string, client: SupabaseClient = supabase) {
  const res = await rpcOk(client, 'activate_email_style', { p_client_id: clientId, p_version_id: versionId });
  if (res.ok) await queryClient.invalidateQueries({ queryKey: emailStyleKey(clientId) });
  return res;
}

/** Back to our standard emails. Saved versions are kept. */
export async function resetEmailStyle(clientId: string, client: SupabaseClient = supabase) {
  const res = await rpcOk(client, 'reset_email_style', { p_client_id: clientId });
  if (res.ok) await queryClient.invalidateQueries({ queryKey: emailStyleKey(clientId) });
  return res;
}

export interface StyleRequest {
  /** The unsaved style; leave out to start from the saved one. */
  style?: StyleFields;
  /** What the client typed or pasted; leave out to only write a new sample. */
  message?: string;
  kind: SampleKind;
  /** Keep the same prospect (after a change); leave out for "Try another". */
  prospectId?: string;
  excludeIds?: string[];
}

/** Updates the style from the client's message (if any) and writes a fresh sample. Never saves. */
export function runStyleAi(clientId: string, req: StyleRequest, client: SupabaseClient = supabase): Promise<AiResult<StyleResult>> {
  return callWizardAi<StyleResult>('style', {
    ...(req.style ? { style: req.style } : {}),
    ...(req.message ? { message: req.message } : {}),
    kind: req.kind,
    ...(req.prospectId ? { prospect_id: req.prospectId } : {}),
    ...(req.excludeIds?.length ? { exclude_ids: req.excludeIds } : {}),
  }, client, clientId);
}
