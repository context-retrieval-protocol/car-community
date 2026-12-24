import { useId, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { JsonViewer } from "@/components/common/content/JsonViewer";
import { ErrorState } from "@/components/common/feedback/ErrorState";
import { LoadingState } from "@/components/common/feedback/LoadingState";
import { ProblemMessage } from "@/components/common/feedback/ProblemMessage";
import { PageHeader } from "@/components/common/layout/PageHeader";
import { Section } from "@/components/common/layout/Section";
import { Breadcrumb } from "@/components/common/navigation/Breadcrumb";
import { StatusBadge } from "@/components/common/status/StatusBadge";
import { ChangesTable } from "@/components/registry/ChangesTable";
import { CheckList } from "@/components/registry/CheckList";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useApproveDraft, useDraft, useReturnDraft } from "@/hooks/use-registry";
import { formatDate } from "@/lib/format";
import { REVIEWS_PATH } from "@/lib/paths";
import { DRAFT_STATE, draftChange, draftName, nextVersion, submitter } from "@/lib/registry-labels";
import type { Draft } from "@/services/registry.service";

const namespaceOf = (authorityId: string | undefined) => authorityId?.split(":")[2] ?? "";

/** Review a change (the ReviewDetail board): what a submission changes, its checks, and the decision (F13). */
export function ReviewPage() {
  const { draftId } = useParams();
  const loaded = useDraft(draftId);
  useDocumentTitle(loaded.data ? draftName(loaded.data.draft) : "Review a change");
  if (loaded.error) return <ErrorState error={loaded.error} onRetry={() => void loaded.refetch()} />;
  if (loaded.isPending) return <LoadingState label="Loading the change" lines={6} />;
  const { draft, etag } = loaded.data;
  const submitted = draft.submittedAt ? `, submitted by ${submitter(draft)} on ${formatDate(draft.submittedAt)}` : "";

  return (
    <>
      <Breadcrumb parent={{ to: REVIEWS_PATH, label: "Reviews" }} current={draftName(draft)} />
      <PageHeader
        title={draftName(draft)}
        identifier={draft.authorityId}
        description={`${draftChange(draft)}${submitted}`}
        badges={draft.state === "in_review" ? undefined : <StatusBadge {...DRAFT_STATE[draft.state]} />}
      />
      {draft.baseVersion ? (
        <Section title="Changes">
          <ChangesTable label="Changes" changes={draft.changes ?? []} />
        </Section>
      ) : (
        <Section title="Description" description="A new registration: the whole description as submitted.">
          <JsonViewer value={draft.cad} fileName={`${namespaceOf(draft.authorityId) || "draft"}-draft.json`} />
        </Section>
      )}
      {draft.registrationEvidence?.length ? (
        <Section title="Evidence offered" description="Sent with the registration request. Open these addresses only if you trust them.">
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {draft.registrationEvidence.map((uri) => (
              <li key={uri} className="text-code [overflow-wrap:anywhere]">
                {uri}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      <div className="max-w-[640px]">
        <CheckList
          title="Checks"
          report={draft.checks?.length ? { passed: draft.checks.every((c) => c.passed), checks: draft.checks } : undefined}
          namespace={namespaceOf(draft.authorityId)}
          checkedAt={draft.submittedAt}
          empty="The checks run when the draft is submitted."
        />
      </div>
      {draft.state === "in_review" ? (
        <Decision draft={draft} etag={etag} />
      ) : (
        <p className="text-muted-foreground">This change is no longer waiting for review.</p>
      )}
    </>
  );
}

/** The note and the two decisions. A return needs the note; approving publishes the next version. */
function Decision({ draft, etag }: { draft: Draft; etag: string }) {
  const navigate = useNavigate();
  const approve = useApproveDraft();
  const giveBack = useReturnDraft();
  const [note, setNote] = useState("");
  const [noteMissing, setNoteMissing] = useState(false);
  const noteId = useId();
  const busy = approve.isPending || giveBack.isPending;
  // The decision moves the draft out of review, and the refreshed draft replaces this panel before a callback given
  // to mutate() would run; so the page moves on when the request itself has finished. A refusal shows below.
  const decide = (request: Promise<unknown>) => request.then(() => navigate(REVIEWS_PATH), () => undefined);

  const onApprove = () => decide(approve.mutateAsync({ draftId: draft.id, etag, ...(note.trim() ? { note: note.trim() } : {}) }));
  const onReturn = () => {
    if (!note.trim()) {
      setNoteMissing(true);
      return;
    }
    void decide(giveBack.mutateAsync({ draftId: draft.id, etag, note: note.trim() }));
  };

  return (
    <section className="flex max-w-[640px] flex-col gap-3" aria-label="Decision">
      <div className="flex flex-col gap-1.5">
        <label htmlFor={noteId} className="font-medium">
          Note to the publisher
        </label>
        <Textarea
          id={noteId}
          rows={3}
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
            setNoteMissing(false);
          }}
          aria-invalid={noteMissing || undefined}
          aria-describedby={`${noteId}-hint`}
        />
        <span id={`${noteId}-hint`} className={`text-[13px] leading-[18px] ${noteMissing ? "text-destructive" : "text-muted-foreground"}`}>
          {noteMissing ? "Say what to change before you return the draft." : "Required if you return the draft."}
        </span>
      </div>
      {approve.error && <ProblemMessage error={approve.error} />}
      {giveBack.error && <ProblemMessage error={giveBack.error} />}
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={onApprove} disabled={busy}>
          Approve and publish
        </Button>
        <Button type="button" variant="outline" onClick={onReturn} disabled={busy}>
          Return to publisher
        </Button>
      </div>
      <p className="text-[13px] leading-[18px] text-muted-foreground">Approving publishes version {nextVersion(draft)}. It does not verify the authority’s claims.</p>
    </section>
  );
}
