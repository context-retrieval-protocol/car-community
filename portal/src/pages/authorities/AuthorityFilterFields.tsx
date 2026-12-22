import { type ReactNode, useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { REGISTRATION } from "@/lib/registry-labels";
import { cn } from "@/lib/utils";
import type { AuthorityFilters, DomainEntry, RegistrationStatus } from "@/services/registry.service";

const SEARCH_DELAY_MS = 300;

/** Search as you type, sent to the registry once typing pauses. */
export function AuthoritySearch({ value, onSearch, className }: { value: string; onSearch: (q: string) => void; className?: string }) {
  const [text, setText] = useState(value);
  const search = useRef(onSearch);
  useEffect(() => {
    search.current = onSearch;
  });
  // A change from outside (clear filters, back button) replaces the text, unless it is what was typed.
  const [synced, setSynced] = useState(value);
  if (value !== synced) {
    setSynced(value);
    if (value !== text.trim()) setText(value);
  }
  useEffect(() => {
    if (text.trim() === value) return;
    const timer = setTimeout(() => search.current(text.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text, value]);
  return (
    <Input
      type="search"
      aria-label="Search authorities"
      placeholder="Search name, identifier or scope"
      value={text}
      onChange={(event) => setText(event.target.value)}
      className={cn("h-9", className)}
    />
  );
}

interface SelectFiltersProps {
  filters: AuthorityFilters;
  domains: DomainEntry[];
  onChange: (change: AuthorityFilters) => void;
  /** Labelled fields for the phone dialog; bare selects with accessible names in the desktop row. */
  labelled?: boolean;
  className?: string;
}

/** The domain and registration filters, shared by the desktop row and the phone dialog. */
export function AuthoritySelectFilters({ filters, domains, onChange, labelled = false, className }: SelectFiltersProps) {
  const field = (id: string, label: string, control: ReactNode) =>
    labelled ? (
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id} className="font-medium">
          {label}
        </label>
        {control}
      </div>
    ) : (
      control
    );
  return (
    <>
      <div className={className}>
        {field(
          "filter-domain",
          "Domain",
          <NativeSelect
            id={labelled ? "filter-domain" : undefined}
            aria-label={labelled ? undefined : "Domain"}
            value={filters.domain ?? ""}
            onChange={(event) => onChange({ domain: event.target.value || undefined })}
            className={cn(labelled && "h-11 text-base")}
          >
            <NativeSelectOption value="">All domains</NativeSelectOption>
            {domains.map((domain) => (
              <NativeSelectOption key={domain.id} value={domain.id}>
                {domain.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>,
        )}
      </div>
      <div className={className}>
        {field(
          "filter-status",
          "Registration status",
          <NativeSelect
            id={labelled ? "filter-status" : undefined}
            aria-label={labelled ? undefined : "Registration status"}
            value={filters.registration ?? ""}
            onChange={(event) => onChange({ registration: (event.target.value || undefined) as RegistrationStatus | undefined })}
            className={cn(labelled && "h-11 text-base")}
          >
            <NativeSelectOption value="">Active and deprecated</NativeSelectOption>
            {(Object.keys(REGISTRATION) as RegistrationStatus[]).map((status) => (
              <NativeSelectOption key={status} value={status}>
                {REGISTRATION[status].label}
              </NativeSelectOption>
            ))}
          </NativeSelect>,
        )}
      </div>
    </>
  );
}
