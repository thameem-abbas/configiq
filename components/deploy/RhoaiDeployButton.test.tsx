// @vitest-environment happy-dom
import * as React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { parseEngineSection } from '@/lib/api/engine';
import { RhoaiDeployButton } from './RhoaiDeployButton';

const adapter = vi.hoisted(() => ({ canDeploy: true, request: vi.fn() }));
const deploy = vi.hoisted(() => ({ fetchDeployModelFacts: vi.fn() }));
vi.mock('@/contexts/RhoaiContext', () => ({ useRhoai: () => adapter }));
vi.mock('@/lib/api/deploy', () => deploy);
const engine = parseEngineSection({
  model: 'Qwen/Qwen3-8B', backend: 'vllm', backend_version: '0.16.0', mode: 'agg',
  agg: { replicas: { value: 1, source: 'evaluated' }, tensor_parallel_size: { value: 1, source: 'evaluated' } },
})!;
const denseTp2 = parseEngineSection({
  model: 'Qwen/Qwen3-32B', backend: 'vllm', backend_version: '0.32.0', mode: 'agg',
  agg: {
    replicas: { value: 1, source: 'evaluated' },
    tensor_parallel_size: { value: 2, source: 'evaluated' },
    moe_tensor_parallel_size: { value: 1, source: 'evaluated' },
    moe_expert_parallel_size: { value: 1, source: 'evaluated' },
  },
})!;
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  adapter.canDeploy = true;
  deploy.fetchDeployModelFacts.mockReset().mockResolvedValue({
    model: 'Qwen/Qwen3-32B',
    isMoe: false,
    architecture: 'Qwen3ForCausalLM',
    source: 'resolved',
  });
  adapter.request.mockReset().mockImplementation(async operation => {
    if (operation.action === 'projects') return { projects: ['models'] };
    if (operation.action === 'review') return {
      reviewId: '12345678-1234-4234-8234-123456789abc', manifest: { kind: 'LLMInferenceService' }, warnings: [],
    };
    if (operation.action === 'submit') return { namespace: 'models', name: 'example', uid: 'uid' };
    return { conditions: [{ type: 'Ready', status: 'False' }] };
  });
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
function button(label: string) {
  const found = Array.from(document.body.querySelectorAll('button')).find(el => el.textContent === label);
  if (!found) throw new Error(`Missing button: ${label}`);
  return found;
}
async function click(label: string) { await act(async () => button(label).click()); }
async function input(id: string, value: string) {
  await act(async () => {
    const el = document.getElementById(id) as HTMLInputElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function open(rendered = engine) {
  await act(async () => root.render(<RhoaiDeployButton engine={rendered} disabledReason={null} />));
  await click('Deploy to OpenShift AI');
  await click('Load permitted projects');
  await act(async () => {
    const select = document.getElementById('rhoai-project') as HTMLSelectElement;
    select.value = 'models'; select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await input('rhoai-name', 'example');
  await input('rhoai-image', 'vllm/vllm-openai:latest');
  await input('rhoai-cpu', '8');
  await input('rhoai-memoryGi', '32');
}
it('keeps the real deployment button absent in standalone mode', async () => {
  adapter.canDeploy = false;
  await act(async () => root.render(<RhoaiDeployButton engine={engine} disabledReason={null} />));
  expect(host.textContent).toBe('');
  expect(adapter.request).not.toHaveBeenCalled();
});
it('requires review and acknowledgement before submit, then retrieves status', async () => {
  await open();
  await click('Review deployment');
  expect(adapter.request).toHaveBeenLastCalledWith(expect.objectContaining({
    action: 'review', intent: expect.objectContaining({
      namespace: 'models', cpu: 8, engine, image: 'vllm/vllm-openai:latest',
    }),
  }));
  expect(button('Create deployment').disabled).toBe(true);
  await act(async () => (document.getElementById('rhoai-confirm') as HTMLInputElement).click());
  await click('Create deployment');
  expect(adapter.request).toHaveBeenLastCalledWith({
    action: 'submit', reviewId: '12345678-1234-4234-8234-123456789abc',
  });
  expect(document.body.textContent).toContain('Readiness is not yet confirmed');
  await click('Refresh deployment status');
  expect(adapter.request).toHaveBeenLastCalledWith({ action: 'status', namespace: 'models', name: 'example', uid: 'uid' });
});
it('does not ask for model facts when the expert layout already maps', async () => {
  await open();
  await click('Review deployment');
  expect(deploy.fetchDeployModelFacts).not.toHaveBeenCalled();
  expect(adapter.request).toHaveBeenLastCalledWith(expect.objectContaining({
    action: 'review', intent: expect.not.objectContaining({ modelFacts: expect.anything() }),
  }));
});

it('resolves model facts before reviewing an ambiguous expert layout', async () => {
  await open(denseTp2);
  await click('Review deployment');
  expect(deploy.fetchDeployModelFacts).toHaveBeenCalledWith({
    model: 'Qwen/Qwen3-32B', modelConfigData: null,
  });
  expect(adapter.request).toHaveBeenLastCalledWith(expect.objectContaining({
    action: 'review',
    intent: expect.objectContaining({
      modelFacts: {
        model: 'Qwen/Qwen3-32B', isMoe: false, architecture: 'Qwen3ForCausalLM', source: 'resolved',
      },
    }),
  }));
});

it('does not send a review when required model facts are unavailable', async () => {
  deploy.fetchDeployModelFacts.mockRejectedValue(
    new Error('The deployment service does not provide model applicability facts.'),
  );
  await open(denseTp2);
  await click('Review deployment');
  expect(document.body.textContent).toContain('does not provide model applicability facts');
  expect(adapter.request.mock.calls.some(([operation]) => operation.action === 'review')).toBe(false);
});

it('invalidates the reviewed manifest when deployment inputs change', async () => {
  await open();
  await click('Review deployment');
  await input('rhoai-cpu', '16');
  expect(document.getElementById('rhoai-confirm')).toBeNull();
  expect(adapter.request.mock.calls.some(([operation]) => operation.action === 'submit')).toBe(false);
});

it('shows readable image validation without sending a malformed review', async () => {
  await open();
  await input('rhoai-image', 'https://invalid/image:latest');
  await click('Review deployment');
  expect(document.body.textContent).toContain('image: Enter an image with a tag');
  expect(document.body.textContent).not.toContain('"invalid_format"');
  expect(adapter.request.mock.calls.some(([operation]) => operation.action === 'review')).toBe(false);
});
