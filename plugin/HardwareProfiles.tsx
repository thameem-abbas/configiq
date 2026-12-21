import React, { useEffect, useState } from 'react';
import {
  Alert, Button, Card, CardBody, Checkbox, Form, FormGroup, FormSelect, FormSelectOption,
  Label, Spinner, Stack, TextArea, TextInput, Title,
} from '@patternfly/react-core';
import {
  approve, loadReview, stageBindings, type Binding, type Candidate, type Change, type Review,
} from './src/hardware';
import { consolePath } from './src/tools';

const grid = { display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))' };
const yaml = { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 14 } as const;

function status(change: Change) {
  if (!change.previous) return 'Pending';
  if (!change.previous.active) return 'Withheld';
  if (change.previous.networkWithheldReasons.length) return 'Network withheld';
  if (change.action === 'revalidate' || (change.blockers.length && change.before === change.after)) {
    if (change.previous.gpuApproval && change.previous.gpuApproval.revision === change.gpuRevision) {
      return 'Network withheld';
    }
    return 'Stale';
  }
  return change.action === 'unchanged' ? 'Approved' : 'Pending changes';
}

function Summary({ change }: { change: Change }) {
  const { previous, blockers, warnings } = change;
  return <Card><CardBody><Stack hasGutter>
    <Title headingLevel="h3">{change.name} <Label>{status(change)}</Label></Title>
    <div>Proposed action: {change.action}
      {previous && <> · Last approved {new Date(previous.approvedAt).toLocaleString()}</>}
    </div>
    {previous && [...previous.withheldReasons, ...previous.networkWithheldReasons].map(reason =>
      <div key={reason}>Withheld: {reason}</div>)}
    {change.retainsGpuApproval && <div>The independent GPU approval will be retained.</div>}
    {change.action === 'revalidate' && <Alert isInline variant="warning" title="Hardware or allocation evidence changed">
      Review the current class evidence before reapproving the same binding.
    </Alert>}
    {change.action === 'remove' && <Alert isInline variant="warning" title="Publishing will withdraw this profile." />}
    {change.replacementClassId && <div>Legacy class ID. Select the discovered class to update it.</div>}
    {change.draMigration && <Alert isInline variant="warning" title="DRA migration requires reapproval">
      Confirm the project, competing allocators, impact on GPU-only consumers and rollback plan.
    </Alert>}
    {warnings.map(({ message }) => <Alert key={message} isInline variant="warning" title={message} />)}
    {blockers.length > 0 && <Alert isInline variant="danger" title={`Blocked: ${blockers.join(', ')}`} />}
    <details open={change.action !== 'unchanged'}>
      <summary>Binding comparison</summary>
      <div style={grid}>
        <div><strong>Last applied</strong><pre style={yaml}>{change.before}</pre></div>
        <div><strong>Staged</strong><pre style={yaml}>{change.after}</pre></div>
      </div>
    </details>
  </Stack></CardBody></Card>;
}

function Editor({ initial, classes, onSave, cancel }: {
  initial: Binding; classes: Candidate[]; onSave: (binding: Binding) => void; cancel: () => void;
}) {
  const network = initial.sharedRoce ?? initial.compositeRoce;
  const [mode, setMode] = useState(initial.sharedRoce ? 'shared' : initial.compositeRoce ? 'composite' : 'gpu');
  const [id, setId] = useState(initial.classId);
  const selected = classes.find(c => c.classId === id || c.legacyClassId === id);
  const [fields, setFields] = useState({
    name: initial.name, formFactor: initial.formFactor, project: network?.project ?? '',
    fabricGroup: network?.fabricGroup ?? '', resource: initial.sharedRoce?.resource ?? '',
    units: String(initial.sharedRoce?.unitsPerPod ?? 1), nads: initial.sharedRoce?.nads.join('\n') ?? '',
  });
  const [connected, setConnected] = useState(network?.allToAll ?? false);
  const [exclusive, setExclusive] = useState(initial.sharedRoce?.exclusivePorts);
  const [provider, setProvider] = useState(initial.infrastructure?.provider ?? '');
  function field(key: keyof typeof fields, label: string) {
    return <FormGroup label={label} fieldId={key} isRequired>
      <TextInput id={key} isRequired value={fields[key]} type={key === 'units' ? 'number' : 'text'}
        onChange={(_, value) => {
          if (['project', 'fabricGroup', 'resource'].includes(key)) {
            setConnected(false); setExclusive(undefined);
          }
          setFields({ ...fields, [key]: value });
        }} />
    </FormGroup>;
  }
  function submit(event: React.FormEvent) {
    event.preventDefault();
    const fabric = { project: fields.project, fabricGroup: fields.fabricGroup, allToAll: connected };
    onSave({
      name: fields.name, classId: id, formFactor: fields.formFactor,
      ...(provider && { infrastructure: { provider } }),
      ...(mode === 'composite' && { compositeRoce: fabric }),
      ...(mode === 'shared' && { sharedRoce: {
        ...fabric, resource: fields.resource, unitsPerPod: Number(fields.units),
        nads: fields.nads.split('\n').map(s => s.trim()).filter(Boolean), exclusivePorts: exclusive,
      } }),
    });
  }
  return <Card><CardBody><Form onSubmit={submit}>
    <Title headingLevel="h2">Edit binding</Title>
    <FormGroup fieldId="class-id" label="Hardware class">
      <FormSelect id="class-id" value={id} onChange={(_, value) => {
        setId(value); setProvider(''); setConnected(false); setExclusive(undefined);
      }}>
        {!classes.some(c => c.classId === id) && <FormSelectOption value={id} label={`Previous class · ${id}`} />}
        {classes.map(c => <FormSelectOption key={c.classId} value={c.classId}
          label={`${c.hardware.gpusPerNode} × ${c.hardware.product} · ${c.classId.slice(7, 19)}`} />)}
      </FormSelect>
    </FormGroup>
    <div style={grid}>{field('name', 'Profile name')}{field('formFactor', 'Confirmed form factor (SXM or PCIE)')}</div>
    {(selected?.infrastructure || provider) && <Checkbox id="provider" isChecked={!!provider}
      label={`Publish infrastructure provider: ${provider || selected?.infrastructure?.provider}`}
      onChange={(_, checked) => setProvider(checked ? selected?.infrastructure?.provider ?? '' : '')} />}
    <FormGroup fieldId="strategy" label="Allocation strategy">
      <FormSelect id="strategy" value={mode} onChange={(_, value) => {
        setMode(value); setConnected(false); setExclusive(undefined);
      }}>
        <FormSelectOption value="gpu" label="Dedicated GPUs only" />
        <FormSelectOption value="shared" label="Dedicated GPUs and whole-node shared RoCE" />
        <FormSelectOption value="composite" label="Composite DRA GPU–NIC pairs (lab only)" />
      </FormSelect>
    </FormGroup>
    {mode !== 'gpu' && <div style={grid}>{field('project', 'Project')}{field('fabricGroup', 'Fabric group')}</div>}
    {mode === 'shared' && <>
      <div style={grid}>{field('resource', 'Shared RDMA resource')}{field('units', 'Units per pod')}</div>
      <FormGroup fieldId="nads" label="Network attachment definitions, one per line" isRequired>
        <TextArea id="nads" isRequired rows={5} value={fields.nads}
          onChange={(_, nads) => {
            setFields({ ...fields, nads }); setConnected(false); setExclusive(undefined);
          }} />
      </FormGroup>
      <Checkbox id="exclusive" label="Participating ports are exclusively reserved" isChecked={exclusive ?? false}
        onChange={(_, value) => setExclusive(value)} />
    </>}
    {mode !== 'gpu' && <Checkbox id="connected" label="All participating ports have all-to-all connectivity"
      isChecked={connected} onChange={(_, value) => setConnected(value)} />}
    <div><Button type="submit">Update local draft</Button>
      <Button type="button" variant="link" onClick={cancel}>Cancel</Button></div>
  </Form></CardBody></Card>;
}

export default function HardwareProfiles() {
  const [review, setReview] = useState<Review>();
  const [draft, setDraft] = useState<Binding[]>([]);
  const [editor, setEditor] = useState<Binding>();
  const [dirty, setDirty] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [published, setPublished] = useState<string[]>();

  function install(next: Review) {
    setReview(next);
    setDraft(next.changes.flatMap(c => c.proposed ? [{ name: c.name, ...c.proposed }] : []));
    setConfirmed(false); setDirty(false); setEditor(undefined);
  }
  async function run(operation: () => Promise<Review>) {
    setBusy(true); setError(''); setPublished(undefined); setConfirmed(false);
    try { install(await operation()); }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to review hardware.'); }
    finally { setBusy(false); }
  }
  useEffect(() => {
    let live = true;
    loadReview().then(next => { if (live) install(next); }, (e: Error) => {
      if (live) setError(e.message);
    }).finally(() => { if (live) setBusy(false); });
    return () => { live = false; };
  }, []);
  function edit(next: Binding[]) {
    setDraft(next); setEditor(undefined); setDirty(true); setConfirmed(false); setPublished(undefined);
  }
  const migration = review?.changes.some(c => c.draMigration);
  const blocked = review?.changes.some(c => c.blockers.length);
  const changed = review?.changes.some(c => c.action !== 'unchanged');
  return <main style={{ padding: 24, maxWidth: 1280, margin: '0 auto', width: '100%', overflow: 'auto' }}>
    <Stack hasGutter>
      <Title headingLevel="h1">Hardware profiles</Title>
      <p>Review discovered hardware and approve IHA bindings for this cluster. Discovery alone grants no access.</p>
      {published && <Alert isInline variant="success" title={`Published ${published.length} profiles`}>
        <a href={consolePath('/recipes')}>Open Recipes</a> to see current approvals in live mode.
        Offline consumers need a fresh export.
      </Alert>}
      {error && <Alert isInline variant="danger" title={error}>Reload the current draft before approving.</Alert>}
      <div><Button variant="secondary" isDisabled={busy} onClick={() => run(loadReview)}>
        {dirty || editor ? 'Discard local edits and reload' : 'Reload inventory'}
      </Button></div>
      {busy ? <Spinner aria-label="Checking hardware profiles" /> : review && <>
        <Title headingLevel="h2">Discovered classes</Title>
        {Object.entries(review.providerErrors).map(([key, reason]) =>
          <Alert key={key} isInline variant="warning" title={`${key}: ${reason}`} />)}
        {Object.entries(review.skipped).map(([reason, count]) => <p key={reason}>Skipped: {count} ({reason})</p>)}
        {!review.classes.length && <p>No eligible GPU classes discovered.</p>}
        <div style={grid}>{review.classes.map(c => {
          const { hardware: h } = c;
          const existing = draft.find(b => b.classId === c.classId || b.classId === c.legacyClassId);
          return <Card key={c.classId}><CardBody><Stack hasGutter>
            <Title headingLevel="h3">{h.gpusPerNode} × {h.product} per node</Title>
            <div>{c.readyNodes}/{c.nodes} nodes ready · NVLink domains: {h.domainSizes?.join(' + ') || 'Unknown'}</div>
            <div>Offers: {Object.keys(c.allocations).join(', ') || 'None'}</div>
            {c.review.length > 0 && <p>Review: {c.review.join(', ')}</p>}
            <details><summary>Topology, ports, selector and allocation evidence</summary><pre style={yaml}>{c.evidence}</pre></details>
            <div><Button variant="secondary" isDisabled={!!editor} onClick={() => setEditor(existing ?? {
              name: '', classId: c.classId, formFactor: h.formFactor ?? '',
            })}>{existing ? `Edit ${existing.name}` : 'Create binding'}</Button></div>
          </Stack></CardBody></Card>;
        })}</div>
        {editor ? <Editor initial={editor} classes={review.classes} cancel={() => setEditor(undefined)}
          onSave={binding => edit([...draft.filter(b => b !== editor), binding])} /> : <>
          <Title headingLevel="h2">Binding draft</Title>
          {!draft.length && <p>No bindings in the draft.</p>}
          {draft.map((b, index) => <div key={index}>
            <strong>{b.name}</strong> · {b.formFactor} · {b.compositeRoce ? 'Composite DRA' : b.sharedRoce ? 'Shared RoCE' : 'GPU only'}
            <Button variant="link" onClick={() => setEditor(b)}>Edit</Button>
            <Button variant="link" isDanger onClick={() => edit(draft.filter(row => row !== b))}>Remove from draft</Button>
          </div>)}
          {dirty ? <>
            <p>Saving replaces the shared draft, including YAML comments. Published bindings stay active until approval.</p>
            <div><Button onClick={() => run(() => stageBindings(review.version, draft))}>Save draft and review</Button></div>
          </> : <>
            <Title headingLevel="h2">Review all changes</Title>
            {!review.changes.length && <p>No profiles approved or pending.</p>}
            {review.changes.map(c => <Summary key={c.name} change={c} />)}
            {migration && <Checkbox id="migration" isChecked={confirmed} onChange={(_, value) => setConfirmed(value)}
              label="I confirm the planned DRA migration and reapproval of the affected bindings" />}
            {changed && <div><Button isDisabled={!!error || blocked || (migration && !confirmed)}
              onClick={() => run(async () => {
                const result = await approve(review, confirmed);
                setPublished(result.published);
                return loadReview();
              })}>Approve and publish all changes</Button></div>}
          </>}
        </>}
      </>}
    </Stack>
  </main>;
}
