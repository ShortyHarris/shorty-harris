import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { QueryClientProvider, focusManager } from '@tanstack/react-query';

// 15 Dec 2026: an n8n bulk rewrite changed PostKing drafts while an admin had the queue open.
// The list never refetched (staleTime: Infinity), so the old wording stayed on screen.

// Any supabase query chain resolves to an empty result; the pending list comes from fetchAllRows.
vi.mock('../lib/supabase', () => {
  const chain: Record<string, unknown> = {};
  const handler: ProxyHandler<Record<string, unknown>> = {
    get: (_t, prop) => {
      if (prop === 'then') return (resolve: (v: unknown) => void) => resolve({ data: [], count: 0, error: null });
      return () => proxy;
    },
  };
  const proxy = new Proxy(chain, handler);
  return { supabase: { from: () => proxy } };
});
vi.mock('../auth/AuthProvider', () => ({ useAuth: () => ({ profile: null }) }));
vi.mock('../lib/fetchAllRows', () => ({ fetchAllRows: vi.fn() }));

import { queryClient } from '../lib/queryClient';
import { fetchAllRows } from '../lib/fetchAllRows';
import {
  useApprovalQueue,
  QUEUE_ITEMS_QUERY_OPTIONS,
  QUEUE_REFRESH_MS,
  serverCopyChanged,
  draftCopyOf,
} from './useApprovalQueue';

const mockedFetchAll = fetchAllRows as unknown as ReturnType<typeof vi.fn>;

let serverBody = 'Old wording';
function pendingRow() {
  return { id: 'm1', prospect_id: 'p1', subject: 'Hello', body: serverBody, approval_status: 'pending' };
}

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);

describe('useApprovalQueue keeps the pending list current', () => {
  beforeEach(() => {
    queryClient.clear();
    serverBody = 'Old wording';
    mockedFetchAll.mockReset();
    mockedFetchAll.mockImplementation(async () => ({ rows: [pendingRow()], truncated: false }));
    focusManager.setFocused(true);
  });
  afterEach(() => {
    vi.useRealTimers();
    focusManager.setFocused(undefined);
  });

  it('no longer caches the list forever', () => {
    expect(QUEUE_ITEMS_QUERY_OPTIONS.staleTime).not.toBe(Infinity);
    expect(QUEUE_ITEMS_QUERY_OPTIONS.refetchOnWindowFocus).toBe(true);
    expect(QUEUE_ITEMS_QUERY_OPTIONS.refetchInterval).toBe(QUEUE_REFRESH_MS);
    expect(QUEUE_REFRESH_MS).toBeLessThanOrEqual(60_000);
  });

  it('shows a body changed in the database within a minute, without a manual reload', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { result } = renderHook(() => useApprovalQueue(), { wrapper });
    await waitFor(() => expect(result.current.items[0]?.body).toBe('Old wording'));
    const firstUpdate = result.current.dataUpdatedAt;

    serverBody = 'Rewritten by n8n';
    await act(async () => { await vi.advanceTimersByTimeAsync(QUEUE_REFRESH_MS + 100); });

    await waitFor(() => expect(result.current.items[0]?.body).toBe('Rewritten by n8n'));
    expect(result.current.dataUpdatedAt).toBeGreaterThan(firstUpdate);
  });

  it('refetches when the window regains focus once the list is stale', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { result } = renderHook(() => useApprovalQueue(), { wrapper });
    await waitFor(() => expect(result.current.items[0]?.body).toBe('Old wording'));

    // Hidden tab: no polling at all.
    act(() => { focusManager.setFocused(false); });
    const callsWhileHidden = mockedFetchAll.mock.calls.length;
    serverBody = 'Changed while away';
    await act(async () => { await vi.advanceTimersByTimeAsync(QUEUE_REFRESH_MS * 3); });
    expect(mockedFetchAll.mock.calls.length).toBe(callsWhileHidden);

    act(() => { focusManager.setFocused(true); });
    await waitFor(() => expect(result.current.items[0]?.body).toBe('Changed while away'));
  });

  it('does not reload on every quick focus switch', async () => {
    const { result } = renderHook(() => useApprovalQueue(), { wrapper });
    await waitFor(() => expect(result.current.items).toHaveLength(1));
    const calls = mockedFetchAll.mock.calls.length;
    act(() => { focusManager.setFocused(false); });
    act(() => { focusManager.setFocused(true); });
    await new Promise((r) => setTimeout(r, 20));
    expect(mockedFetchAll.mock.calls.length).toBe(calls);
  });

  it('still loads the list through fetchAllRows paging', async () => {
    const { result } = renderHook(() => useApprovalQueue(), { wrapper });
    await waitFor(() => expect(result.current.items).toHaveLength(1));
    expect(mockedFetchAll).toHaveBeenCalled();
  });
});

describe('serverCopyChanged (edit modal notice)', () => {
  const base = { subject: 'Hello', body: 'Old wording' };

  it('is false when the server copy matches what the admin started from', () => {
    expect(serverCopyChanged(base, { subject: 'Hello', body: 'Old wording' })).toBe(false);
  });

  it('ignores surrounding whitespace', () => {
    expect(serverCopyChanged(base, { subject: 'Hello ', body: 'Old wording\n' })).toBe(false);
  });

  it('is true when the body or the subject changed on the server', () => {
    expect(serverCopyChanged(base, { subject: 'Hello', body: 'New wording' })).toBe(true);
    expect(serverCopyChanged(base, { subject: 'Hi there', body: 'Old wording' })).toBe(true);
  });

  it('is false once the draft has left the list (nothing to compare)', () => {
    expect(serverCopyChanged(base, null)).toBe(false);
  });

  it('treats a null subject as empty', () => {
    expect(draftCopyOf({ subject: null, body: 'x' })).toEqual({ subject: '', body: 'x' });
  });
});
