import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import { Navigate, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { ErrorState } from "@/components/common/feedback/ErrorState";
import { LoadingState } from "@/components/common/feedback/LoadingState";
import { ProblemMessage } from "@/components/common/feedback/ProblemMessage";
import { PageHeader } from "@/components/common/layout/PageHeader";
import { Breadcrumb } from "@/components/common/navigation/Breadcrumb";
import { CheckList } from "@/components/registry/CheckList";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useAuthority, useDomains, useDraft, useNamespaces, useOpenDraft, useSaveDraft, useSubmitDraft } from "@/hooks/use-registry";
import { formatDate, formatTime } from "@/lib/format";
import { authorityPath, draftPath, REGISTRATIONS_PATH } from "@/lib/paths";
import { ApiError } from "@/services/api-error";
import type { CheckReport, CheckResult, Draft, DraftInput } from "@/services/registry.service";
import {
  authorityIdOf,
  CAPABILITIES,
  DEFINITION_SETS,
  emptyEndpoint,
  emptyForm,
  type EndpointForm,
  fromCad,
  type RegisterForm,
  SIGN_IN,
  toCad,
  toVisibility,
} from "./register-form";

/** How long the form waits after the last change before it saves the draft and checks it again. */
export const AUTOSAVE_MS = 1500;
/** The name part of an identifier, as the contract AuthorityId pattern has it: letters of either case, digits, hyphens and underscores, no hyphen at either end. */
const SHORT_ID = /^[A-Za-z0-9_]([A-Za-z0-9_-]{0,62}[A-Za-z0-9_])?$/;

/** A labelled field with its hint or error: errors come from the checks, by the field's path in the CAD. */
function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: (props: { id: string; "aria-invalid"?: true; "aria-describedby"?: string }) => ReactNode }) {
  const id = useId();
  const noteId = useId();
  const note = error ?? hint;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      {children({ id, ...(error ? { "aria-invalid": true as const } : {}), ...(note ? { "aria-describedby": noteId } : {}) })}
      {note && (
        <span id={noteId} className={error ? "text-[13px] leading-[18px] text-destructive" : "text-[13px] leading-[18px] text-muted-foreground"}>
          {error ?? hint}
        </span>
      )}
    </div>
  );
}

function FormSection({ title, last, children }: { title: string; last?: boolean; children: ReactNode }) {
  return (
    <section className={`flex flex-col gap-4 ${last ? "" : "border-b border-row-border pb-7"}`}>
      <h2 className="heading-section">{title}</h2>
      {children}
    </section>
  );
}

const Pair = ({ children }: { children: ReactNode }) => <div className="grid grid-cols-[repeat(auto-fit,minmax(min(240px,100%),1fr))] gap-4">{children}</div>;

/** The first failure the checks report at this path, or under it. */
function errorAt(report: CheckReport | undefined, path: string): string | undefined {
  return report?.checks.find((c) => !c.passed && c.path && (c.path === path || c.path.startsWith(`${path}/`)))?.message;
}

/**
 * Register an authority (the Register board): one form for the whole CAD. Once the identifier is complete the draft
 * is saved after each pause in typing and checked again, so every check is seen live; Save draft does it at once.
 */
export function RegisterPage() {
  const { draftId } = useParams();
  const [search] = useSearchParams();
  // The form that created this draft is still showing it: keep it, so nothing typed meanwhile is lost.
  const keptForm = (useLocation().state as { keepForm?: unknown } | null)?.keepForm;
  const kept = typeof keptForm === "string";
  // Edit on an authority's page: a change to it, started from its published CAD unless a draft is already open.
  const changeOf = draftId ? undefined : (search.get("authority") ?? undefined);
  const loaded = useDraft(kept ? undefined : draftId);
  const open = useOpenDraft(changeOf);
  const published = useAuthority(changeOf && open.data === null ? changeOf : undefined);
  const namespaces = useNamespaces();
  const pending = (draftId && !kept && loaded.isPending) || (changeOf && (open.isPending || (open.data === null && published.isPending))) || namespaces.isPending;
  if (pending) return <LoadingState label="Loading the form" lines={6} />;
  const error = (draftId && loaded.error) || (changeOf && (open.error || published.error)) || namespaces.error;
  if (error) return <ErrorState error={error} onRetry={() => void Promise.all([loaded.refetch(), open.refetch(), published.refetch(), namespaces.refetch()])} />;
  if (changeOf && open.data) return <Navigate to={draftPath(open.data.id)} replace />;

  let initial: Initial | undefined;
  if (loaded.data) {
    const { draft, etag } = loaded.data;
    initial = {
      form: fromCad(draft.cad, draft.visibility),
      base: draft.cad,
      saved: { id: draft.id, etag },
      checks: draft.checks,
      draft,
      identityFixed: Boolean(draft.baseVersion || draft.submittedAt),
      change: Boolean(draft.baseVersion),
    };
  } else if (published.data) {
    const { cad, visibility } = published.data;
    initial = { form: fromCad(cad, visibility ?? { level: "signed-in" }), base: cad, identityFixed: true, change: true };
  }
  // A new form starts on the first namespace the caller may publish under.
  const formKey = kept ? keptForm : (draftId ?? changeOf ?? "new");
  return <RegisterForm key={formKey} formKey={formKey} initial={initial} namespaces={namespaces.items.map((n) => n.name)} />;
}

interface Initial {
  form: RegisterForm;
  /** The CAD the form was filled from: a saved draft's, or the published one a change starts from. */
  base: Record<string, unknown>;
  /** The saved draft, once there is one. */
  saved?: { id: string; etag: string };
  checks?: CheckResult[];
  /** The draft as read; absent while the form that created it is still showing. */
  draft?: Pick<Draft, "state" | "submittedAt">;
  /** The identifier can no longer change: the authority is published, or the draft was submitted once. */
  identityFixed: boolean;
  /** A change to a published authority, not a new registration. */
  change: boolean;
}

/** What the header says about a draft that can no longer be changed. */
function lockedStatus(draft: Pick<Draft, "state" | "submittedAt">): string {
  if (draft.state === "published") return "Published. Start a change from the authority's page.";
  return `Submitted for review${draft.submittedAt ? ` on ${formatDate(draft.submittedAt)}` : ""}. It cannot be changed while it waits.`;
}

/**
 * The form. What it started from is kept for its whole life: once the first save gives the draft an address the page
 * moves there with the same form, which then has no starting point passed in.
 */
function RegisterForm({ initial: given, formKey, namespaces }: { initial?: Initial; formKey: string; namespaces: string[] }) {
  const [initial] = useState(given);
  const navigate = useNavigate();
  const domains = useDomains();
  const save = useSaveDraft();
  const submit = useSubmitDraft();
  // A draft in review or published is shown as it is, and nothing on the form can change it.
  const locked = initial?.draft && (initial.draft.state === "in_review" || initial.draft.state === "published") ? initial.draft : undefined;
  const [form, setForm] = useState<RegisterForm>(() => initial?.form ?? emptyForm(namespaces[0]));
  const [draft, setDraft] = useState<{ id: string; etag: string } | undefined>(initial?.saved);
  const [report, setReport] = useState<CheckReport | undefined>(initial?.checks?.length ? { passed: initial.checks.every((c) => c.passed), checks: initial.checks } : undefined);
  const [savedAt, setSavedAt] = useState<string | undefined>();
  // The form as last saved: Submit needs what is shown to be exactly what was saved and checked.
  const [savedForm, setSavedForm] = useState<RegisterForm | undefined>(initial?.saved ? initial.form : undefined);
  const dirty = useRef(false);
  const title = initial?.change ? `Edit ${initial.form.name || "authority"}` : "Register an authority";
  useDocumentTitle(initial?.change ? title : form.name || title);

  const domainList = useMemo(() => domains.items.map((d) => ({ id: d.id, name: d.name, description: d.description })), [domains.items]);
  const ready = Boolean(form.namespace) && SHORT_ID.test(form.shortId.trim());
  // Submission needs the draft saved as shown, and every check passed on that save.
  const submittable = Boolean(draft) && form === savedForm && report?.passed === true && !save.isPending && !submit.isPending && !locked;

  const persist = () => {
    if (!ready || save.isPending || locked) return;
    dirty.current = false;
    const sent = form;
    const input: DraftInput = { cad: toCad(form, domainList, initial?.base) as DraftInput["cad"], visibility: toVisibility(form) };
    save.mutate(
      { draftId: draft?.id, etag: draft?.etag, input },
      {
        onSuccess: (result) => {
          setDraft({ id: result.draft.id, etag: result.etag });
          setSavedForm(sent);
          setReport(result.report);
          setSavedAt(new Date().toISOString());
          if (!draft) navigate(draftPath(result.draft.id), { replace: true, state: { keepForm: formKey } });
        },
      },
    );
  };

  const send = () => {
    if (!draft || !submittable) return;
    // Moves on when the request has finished, even if the refreshed draft re-renders the page meanwhile.
    submit.mutateAsync({ draftId: draft.id, etag: draft.etag }).then(
      ({ draft: sent }) => navigate(sent.state === "published" && sent.authorityId ? authorityPath(sent.authorityId) : REGISTRATIONS_PATH),
      // A check that fails now shows in the checklist and at its field, as after a save.
      (error: unknown) => {
        if (error instanceof ApiError && error.problem.errors?.length) setReport({ passed: false, checks: error.problem.errors });
      },
    );
  };

  // Live checks: save and check after each pause in typing, once the identifier is complete.
  useEffect(() => {
    if (!dirty.current || !ready) return;
    const timer = setTimeout(persist, AUTOSAVE_MS);
    return () => clearTimeout(timer);
  });

  const update = (change: Partial<RegisterForm>) => {
    dirty.current = true;
    setForm((f) => ({ ...f, ...change }));
  };
  const updateEndpoint = (index: number, change: Partial<EndpointForm>) =>
    update({ endpoints: form.endpoints.map((e, i) => (i === index ? { ...e, ...change } : e)) });
  const toggleCapability = (id: string, on: boolean) => update({ capabilities: on ? [...new Set([...form.capabilities, id])] : form.capabilities.filter((c) => c !== id) });

  return (
    <>
      <Breadcrumb parent={{ to: REGISTRATIONS_PATH, label: "Registrations" }} current="Register" />
      <PageHeader
        title={title}
        description={
          locked ? lockedStatus(locked) : savedAt ? `Draft saved at ${formatTime(savedAt)}.` : draft ? "Saved draft." : "Not saved yet. The draft is saved once the identifier is complete."
        }
        actions={
          <>
            <Button type="button" variant="outline" onClick={persist} disabled={!ready || save.isPending || Boolean(locked)}>
              Save draft
            </Button>
            <Button type="button" onClick={send} disabled={!submittable}>
              Submit for review
            </Button>
          </>
        }
      />
      {save.error && <ProblemMessage error={save.error} />}
      {submit.error && <ProblemMessage error={submit.error} />}
      <div className="flex flex-wrap gap-10">
        <form className="flex max-w-[640px] min-w-0 flex-[999_1_420px] flex-col gap-7" onSubmit={(e) => { e.preventDefault(); persist(); }}>
          <fieldset disabled={Boolean(locked)} className="contents">
            <FormSection title="Identity">
              <Pair>
                <Field label="Name" error={errorAt(report, "/cad/name")}>{(p) => <Input {...p} value={form.name} onChange={(e) => update({ name: e.target.value })} />}</Field>
                <Field label="Publisher" error={errorAt(report, "/cad/publisher")}>{(p) => <Input {...p} value={form.publisher} onChange={(e) => update({ publisher: e.target.value })} />}</Field>
              </Pair>
              <Pair>
                <Field label="Namespace" error={errorAt(report, "/cad/authorityId")}>
                  {(p) => (
                    <NativeSelect {...p} value={form.namespace} onChange={(e) => update({ namespace: e.target.value })} disabled={Boolean(initial?.saved) || initial?.identityFixed}>
                      {namespaces.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </NativeSelect>
                  )}
                </Field>
                <Field label="Short identifier" hint={form.shortId && !ready ? "Letters, digits, hyphens and underscores, at most 64, not beginning or ending with a hyphen." : undefined}>
                  {(p) => <Input {...p} value={form.shortId} onChange={(e) => update({ shortId: e.target.value })} autoComplete="off" disabled={initial?.identityFixed} />}
                </Field>
              </Pair>
              <div className="text-[13px] leading-[18px] text-muted-foreground">
                Permanent identifier: <span className="text-code text-foreground">{authorityIdOf(form)}</span>. It cannot change after the first submission.
              </div>
              <Field label="Description" error={errorAt(report, "/cad/description")}>{(p) => <Textarea {...p} rows={3} value={form.description} onChange={(e) => update({ description: e.target.value })} />}</Field>
              <Field label="Documentation (optional)" error={errorAt(report, "/cad/documentation")}>{(p) => <Input {...p} placeholder="https://" value={form.documentation} onChange={(e) => update({ documentation: e.target.value })} />}</Field>
            </FormSection>

            <FormSection title="Scope">
              <Field label="Domain" error={errorAt(report, "/cad/domains")}>
                {(p) => (
                  <NativeSelect {...p} value={form.domainId} onChange={(e) => update({ domainId: e.target.value })}>
                    <option value="">Choose a domain</option>
                    {domainList.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </NativeSelect>
                )}
              </Field>
              <Field label="What it covers" error={errorAt(report, "/cad/scope/description")}>{(p) => <Textarea {...p} rows={3} value={form.covers} onChange={(e) => update({ covers: e.target.value })} />}</Field>
              <Field label="What it does not cover" hint="Say this plainly. Agents use it to rule an authority out." error={errorAt(report, "/cad/scope/limitations")}>
                {(p) => <Textarea {...p} rows={3} value={form.notCovered} onChange={(e) => update({ notCovered: e.target.value })} />}
              </Field>
              <Field label="Resource types" hint="The identifiers of the resource types it controls, one per line, as its semantic model defines them." error={errorAt(report, "/cad/scope/resourceTypeIds")}>
                {(p) => <Textarea {...p} rows={2} placeholder="urn:acme:records:retention-schedule" value={form.resourceTypes} onChange={(e) => update({ resourceTypes: e.target.value })} />}
              </Field>
              <Field label="Boundaries (optional)">{(p) => <Input {...p} placeholder="Business units, regions or environments" value={form.boundaries} onChange={(e) => update({ boundaries: e.target.value })} />}</Field>
            </FormSection>

            <FormSection title={form.endpoints.length > 1 ? "Endpoints" : "Endpoint"}>
              {form.endpoints.map((endpoint, i) => (
                <div key={i} className="flex flex-col gap-4">
                  {form.endpoints.length > 1 && <h3 className="font-medium">Endpoint {i + 1}</h3>}
                  <Field label="Address" error={errorAt(report, `/cad/mcpEndpoints/${i}/uri`)}>{(p) => <Input {...p} value={endpoint.uri} placeholder="https://" onChange={(e) => updateEndpoint(i, { uri: e.target.value })} />}</Field>
                  <Pair>
                    <Field label="MCP versions">{(p) => <Input {...p} value={endpoint.mcpVersions} onChange={(e) => updateEndpoint(i, { mcpVersions: e.target.value })} />}</Field>
                    <Field label="CRP versions">{(p) => <Input {...p} value={endpoint.crpVersions} onChange={(e) => updateEndpoint(i, { crpVersions: e.target.value })} />}</Field>
                  </Pair>
                  <Pair>
                    <Field label="Sign-in">
                      {(p) => (
                        <NativeSelect {...p} value={endpoint.signIn} onChange={(e) => updateEndpoint(i, { signIn: e.target.value as EndpointForm["signIn"] })}>
                          {SIGN_IN.map((s) => (
                            <option key={s.value} value={s.value}>
                              {s.label}
                            </option>
                          ))}
                        </NativeSelect>
                      )}
                    </Field>
                    <Field label="Serves">
                      {(p) => (
                        <NativeSelect {...p} value={endpoint.shared ? "shared" : "one"} onChange={(e) => updateEndpoint(i, { shared: e.target.value === "shared" })}>
                          <option value="one">This authority only</option>
                          <option value="shared">Several authorities</option>
                        </NativeSelect>
                      )}
                    </Field>
                  </Pair>
                  {endpoint.shared && (
                    <Field label="Header that selects this authority" error={errorAt(report, `/cad/mcpEndpoints/${i}/authoritySelector`)}>
                      {(p) => <Input {...p} placeholder="X-Context-Authority" value={endpoint.selector} onChange={(e) => updateEndpoint(i, { selector: e.target.value })} />}
                    </Field>
                  )}
                  {i > 0 && (
                    <div>
                      <Button type="button" variant="outline" onClick={() => update({ endpoints: form.endpoints.filter((_, j) => j !== i) })}>
                        Remove endpoint {i + 1}
                      </Button>
                    </div>
                  )}
                </div>
              ))}
              <div>
                <Button type="button" variant="outline" onClick={() => update({ endpoints: [...form.endpoints, emptyEndpoint()] })}>
                  Add another endpoint
                </Button>
              </div>
            </FormSection>

            <FormSection title="Semantic model">
              <Field label="CRP entry reference" hint="Where agents start reading this authority's definitions." error={errorAt(report, "/cad/semanticModel")}>
                {(p) => <Input {...p} value={form.entryRef} onChange={(e) => update({ entryRef: e.target.value })} />}
              </Field>
              <Field label="Definitions offered">
                {(p) => (
                  <NativeSelect {...p} value={form.definitions} onChange={(e) => update({ definitions: e.target.value })}>
                    {DEFINITION_SETS.map((d) => (
                      <option key={d.value} value={d.value}>
                        {d.label}
                      </option>
                    ))}
                  </NativeSelect>
                )}
              </Field>
              <fieldset className="flex flex-col gap-2">
                <legend className="pb-1.5 font-medium">Capabilities supported</legend>
                {CAPABILITIES.map((c) => (
                  <label key={c.id} className="flex items-center gap-2">
                    <input type="checkbox" className="size-4 accent-primary" checked={form.capabilities.includes(c.id)} onChange={(e) => toggleCapability(c.id, e.target.checked)} />
                    {c.label}
                  </label>
                ))}
                <span className="text-[13px] leading-[18px] text-muted-foreground">Each is declared, supported or not, so agents never assume one.</span>
              </fieldset>
            </FormSection>

            <FormSection title="Visibility" last>
              <Field label="Who can find it">
                {(p) => (
                  <NativeSelect {...p} value={form.visibility} onChange={(e) => update({ visibility: e.target.value as RegisterForm["visibility"] })}>
                    <option value="signed-in">Everyone signed in to this registry</option>
                    <option value="groups">Selected groups</option>
                    <option value="public">Anyone, without signing in</option>
                  </NativeSelect>
                )}
              </Field>
              {form.visibility === "groups" && (
                <Field label="Groups" hint="Group names from your identity provider, separated by commas.">
                  {(p) => <Input {...p} value={form.groups} onChange={(e) => update({ groups: e.target.value })} />}
                </Field>
              )}
            </FormSection>
          </fieldset>
        </form>
        <aside className="flex-[1_1_240px] self-start">
          <CheckList title="Before you submit" report={report} namespace={form.namespace} checkedAt={report ? savedAt : undefined} empty="The checks run once the draft is saved." />
        </aside>
      </div>
    </>
  );
}
