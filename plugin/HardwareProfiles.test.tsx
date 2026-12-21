// @vitest-environment happy-dom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import HardwareProfiles from './HardwareProfiles';
import { canManageHardware } from './src/hardware';

const host = document.createElement('div');
const fetcher = vi.fn();
const gpu = { classId: 'gpu', formFactor: 'SXM' };
const review = {
  version: '12', revision: 'pin', providerErrors: {}, skipped: {},
  classes: [{
    classId: 'gpu', hardware: { product: 'H200', gpusPerNode: 8, domainSizes: [8], formFactor: null },
    nodes: 2, readyNodes: 2, allocations: { devicePlugin: {} }, review: [], evidence: 'selector: {}',
  }],
  changes: [{
    name: 'pool', action: 'edit', before: 'formFactor: SXM', after: 'compositeRoce: {}',
    previous: { binding: gpu, active: true, approvedAt: '2026-12-01T00:00:00Z' },
    proposed: { ...gpu, compositeRoce: { project: 'lab', fabricGroup: 'a', allToAll: true } },
    draMigration: true,
  }],
};
let root: ReturnType<typeof createRoot>;
async function mount() {
  vi.stubGlobal('fetch', fetcher);
  root = createRoot(host);
  await act(async () => root.render(<HardwareProfiles />));
}
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
  fetcher.mockReset();
});
function button(text: string) {
  const match = [...host.querySelectorAll('button')].find(item => item.textContent?.includes(text));
  if (!match) throw new Error(`Missing ${text}`);
  return match;
}

it('fails closed both on the access probe and on direct navigation', async () => {
  fetcher.mockImplementation(() => Response.json({ message: 'Access denied' }, { status: 403 }));
  await mount();
  expect(await canManageHardware()).toBe(false);
  expect(host.textContent).toContain('Access denied');
  expect(host.textContent).not.toContain('Discovered classes');
});

it('requires DRA confirmation, posts only reviewed pins and locks a stale review', async () => {
  fetcher.mockResolvedValueOnce(Response.json(review))
    .mockResolvedValueOnce(Response.json({ message: 'revision_changed' }, { status: 409 }));
  await mount();
  expect(host.textContent).toContain('8 × H200');
  expect(button('Approve').disabled).toBe(true);
  await act(async () => host.querySelector<HTMLInputElement>('#migration')!.click());
  expect(button('Approve').disabled).toBe(false);
  await act(async () => button('Approve').click());
  expect(fetcher.mock.calls[1][0]).toBe('/community-plugins/configiq/hardware/apply');
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({ version: '12', revision: 'pin', confirmDra: true });
  expect(host.textContent).toContain('revision_changed');
  expect(button('Approve').disabled).toBe(true);
});

it('does not publish a draft removal, including when it would empty the catalog', async () => {
  fetcher.mockResolvedValueOnce(Response.json(review)).mockResolvedValueOnce(Response.json({
    ...review, changes: [{ ...review.changes[0], action: 'remove', proposed: null, draMigration: false }],
  }));
  await mount();
  await act(async () => button('Remove from draft').click());
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(host.textContent).not.toContain('Approve and publish');
  await act(async () => button('Save draft').click());
  expect(fetcher.mock.calls[1][0]).toBe('/community-plugins/configiq/hardware/stage');
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({ version: '12', bindings: [] });
  expect(host.textContent).toContain('withdraw this profile');
});

it('keeps the other bindings and the shared approval separate from the local edit', async () => {
  const other = { ...review.changes[0], name: 'second', proposed: { ...gpu, classId: 'other' } };
  fetcher.mockResolvedValueOnce(Response.json({ ...review, changes: [...review.changes, other] }))
    .mockResolvedValueOnce(Response.json({ message: 'draft_changed' }, { status: 409 }));
  await mount();
  await act(async () => button('Edit pool').click());
  const strategy = host.querySelector<HTMLSelectElement>('#strategy')!;
  await act(async () => {
    strategy.value = 'gpu';
    strategy.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await act(async () => {
    host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  expect(fetcher).toHaveBeenCalledTimes(1);
  await act(async () => button('Save draft').click());
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({
    version: '12', bindings: [{ name: 'second', ...other.proposed }, { name: 'pool', ...gpu }],
  });
  expect(host.textContent).toContain('draft_changed');
  expect(host.textContent).not.toContain('Approve and publish');
});
