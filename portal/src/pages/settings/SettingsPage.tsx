import { type FormEvent, useState } from "react";
import { ErrorState } from "@/components/common/feedback/ErrorState";
import { LoadingState } from "@/components/common/feedback/LoadingState";
import { ProblemMessage } from "@/components/common/feedback/ProblemMessage";
import { FormField as TextField, SwitchField as Switch } from "@/components/common/form/FormField";
import { PageHeader } from "@/components/common/layout/PageHeader";
import { Section } from "@/components/common/layout/Section";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useSaveSettings, useSettings } from "@/hooks/use-registry";
import type { Settings } from "@/services/registry.service";

/** Settings a host serving the portal may decide itself and leave off the page (PortalExtension.hiddenSettings). */
export type HiddenSetting = "anonymousDiscovery";

/** Settings (the Settings board): the registry's name and its policies (F26), for administrators. */
export function SettingsPage({ hidden = [] }: { hidden?: readonly HiddenSetting[] }) {
  useDocumentTitle("Settings");
  const read = useSettings();
  // A reload, after someone else changed the settings, starts the form again from what is saved now.
  const [reloads, setReloads] = useState(0);
  if (read.error) return <ErrorState error={read.error} onRetry={() => void read.refetch()} />;
  if (read.isPending) return <LoadingState label="Loading the settings" lines={6} />;
  const reload = () => void read.refetch().then(() => setReloads((n) => n + 1));
  return <SettingsForm key={reloads} settings={read.data.settings} etag={read.data.etag} onReload={reload} hidden={hidden} />;
}

/** The form; etag is always the latest, since a save puts its answer, with the next ETag, where the page reads it. */
function SettingsForm({ settings, etag, onReload, hidden }: { settings: Settings; etag: string; onReload: () => void; hidden: readonly HiddenSetting[] }) {
  const save = useSaveSettings();
  const [form, setForm] = useState(settings);
  const [networks, setNetworks] = useState((settings.allowedPrivateNetworks ?? []).join("\n"));
  const set = (change: Partial<Settings>) => setForm((f) => ({ ...f, ...change }));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const allowedPrivateNetworks = [...new Set(networks.split("\n").map((n) => n.trim()).filter(Boolean))];
    save.mutate({ etag, settings: { ...form, allowedPrivateNetworks } });
  };
  const stale = save.error && typeof save.error === "object" && "status" in save.error && save.error.status === 412;

  return (
    <form onSubmit={submit} className="flex max-w-[640px] flex-col gap-7">
      <PageHeader
        title="Settings"
        actions={
          <Button type="submit" disabled={save.isPending}>
            Save changes
          </Button>
        }
      />
      {save.error && <ProblemMessage error={save.error} />}
      {stale && (
        <div>
          <Button type="button" variant="outline" onClick={onReload}>
            Load the current settings
          </Button>
        </div>
      )}
      {save.isSuccess && (
        <p role="status" className="text-muted-foreground">
          Saved.
        </p>
      )}
      <Section title="Registry">
        <TextField label="Name">{(p) => <Input {...p} value={form.name} onChange={(e) => set({ name: e.target.value })} required />}</TextField>
        <TextField label="Operator" hint="Shown to agents as the source of verifications.">
          {(p) => <Input {...p} value={form.operator} onChange={(e) => set({ operator: e.target.value })} required />}
        </TextField>
        <TextField label="Contact">{(p) => <Input {...p} value={form.contact} onChange={(e) => set({ contact: e.target.value })} required />}</TextField>
      </Section>
      <Section title="Policies">
        <Switch label="Review drafts before publishing" hint="When off, a draft that passes all checks is published at once." checked={form.reviewRequired} onChange={(reviewRequired) => set({ reviewRequired })} />
        {!hidden.includes("anonymousDiscovery") && (
          <Switch
            label="Allow discovery without signing in"
            hint="Only authorities visible to anyone are returned."
            checked={form.anonymousDiscovery}
            onChange={(anonymousDiscovery) => set({ anonymousDiscovery })}
          />
        )}
        <Switch
          label="Check endpoints every hour"
          hint="Results appear on each authority. Status is never changed automatically."
          checked={form.endpointChecks}
          onChange={(endpointChecks) => set({ endpointChecks })}
        />
        <TextField
          label="Private networks endpoint checks may reach"
          hint="One network per line in CIDR form, such as 10.20.0.0/16, within the private ranges. Loopback and cloud metadata addresses are never reached."
        >
          {(p) => <Textarea {...p} rows={3} value={networks} onChange={(e) => setNetworks(e.target.value)} spellCheck={false} />}
        </TextField>
        <TextField label="Keep audit entries for (years)" hint="Older entries are removed once a day. Seven years unless changed.">
          {(p) => (
            <Input {...p} type="number" min={1} max={100} value={form.auditRetentionYears ?? 7} onChange={(e) => set({ auditRetentionYears: Number(e.target.value) })} className="w-28" required />
          )}
        </TextField>
      </Section>
    </form>
  );
}
