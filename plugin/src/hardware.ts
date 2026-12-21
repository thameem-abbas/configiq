import { z } from 'zod';

const fabric = z.strictObject({
  project: z.string(), fabricGroup: z.string(), allToAll: z.boolean(),
});
const binding = z.strictObject({
  classId: z.string(), formFactor: z.string(),
  infrastructure: z.strictObject({ provider: z.string() }).optional(),
  sharedRoce: fabric.extend({
    resource: z.string(), unitsPerPod: z.number(), nads: z.array(z.string()),
    exclusivePorts: z.boolean().optional(),
  }).optional(),
  compositeRoce: fabric.optional(),
});
const candidate = z.object({
  classId: z.string(), legacyClassId: z.string().optional(), nodes: z.number(), readyNodes: z.number(),
  hardware: z.object({
    product: z.string(), gpusPerNode: z.number(), formFactor: z.string().nullable(),
    domainSizes: z.array(z.number()).nullable(),
  }),
  infrastructure: z.object({ provider: z.string() }).nullish(),
  allocations: z.record(z.string(), z.unknown()), evidence: z.string(), review: z.array(z.string()),
});
const reasons = z.array(z.string()).default([]);
const change = z.object({
  name: z.string(), action: z.string(), before: z.string(), after: z.string(),
  proposed: binding.nullable(),
  previous: z.object({
    binding, active: z.boolean(), approvedAt: z.string(), withheldReasons: reasons,
    networkWithheldReasons: reasons, gpuApproval: z.object({ approvedAt: z.string(), revision: z.string() }).optional(),
  }).nullable(),
  warnings: z.array(z.object({ message: z.string() })).default([]), blockers: reasons,
  draMigration: z.boolean().optional(), retainsGpuApproval: z.boolean().optional(),
  replacementClassId: z.string().optional(),
  gpuRevision: z.string().optional(),
});
const review = z.object({
  version: z.string().min(1), revision: z.string().min(1),
  classes: z.array(candidate), changes: z.array(change),
  providerErrors: z.record(z.string(), z.string()), skipped: z.record(z.string(), z.number()),
});
export type Candidate = z.infer<typeof candidate>;
export type Binding = z.infer<typeof binding> & { name: string };
export type Change = z.infer<typeof change>;
export type Review = z.infer<typeof review>;

async function request(action: string, body: unknown = {}): Promise<unknown> {
  const response = await fetch(`/community-plugins/configiq/hardware/${action}`, {
    method: 'POST', credentials: 'same-origin', redirect: 'error', cache: 'no-store',
    headers: { 'Content-Type': 'application/json', 'X-ConfigIQ': 'hardware' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(90000),
  });
  if (!response.ok) {
    const detail = z.object({ message: z.string() }).safeParse(await response.json().catch(() => null));
    throw new Error(detail.success ? detail.data.message : `Hardware administration unavailable (${response.status}).`);
  }
  return response.json();
}

export async function canManageHardware() {
  try {
    return z.object({ allowed: z.literal(true) }).safeParse(await request('access')).success;
  } catch {
    return false;
  }
}

export async function loadReview() {
  return review.parse(await request('review'));
}

export async function stageBindings(version: string, bindings: Binding[]) {
  return review.parse(await request('stage', { version, bindings }));
}

export async function approve({ version, revision }: Review, confirmDra: boolean) {
  return z.object({ published: z.array(z.string()) }).parse(
    await request('apply', { version, revision, confirmDra }),
  );
}
