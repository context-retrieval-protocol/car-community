/**
 * The portal as a library, for a host that serves the registry and adds pages of its own (an Enterprise edition, for
 * one). The host builds its own bundle: it calls mountPortal with its pages and menu, and builds those pages from the
 * parts exported here, so they look and behave as the registry's own. Nothing outside this file is a public surface.
 *
 * The host brings its stylesheet: it imports the portal's src/index.css and adds an @source for its own pages, so
 * Tailwind finds the classes on both.
 */

export { mountPortal, PortalProviders } from "./portal";
export { createRoutes, type PortalExtension } from "@/app/routes";
export type { HiddenSetting } from "@/pages/settings/SettingsPage";
export { MENU, REGISTRY_TITLE, type MenuItem, type MenuSection } from "@/app/menu";

export { CodeBlock } from "@/components/common/content/CodeBlock";
export { CopyBox } from "@/components/common/content/CopyBox";
export { CopyButton } from "@/components/common/content/CopyButton";
export { FieldList, type FieldItem } from "@/components/common/content/FieldList";
export { DataTable, type DataColumn } from "@/components/common/data/DataTable";
export { ListFooter } from "@/components/common/data/ListFooter";
export { EmptyState } from "@/components/common/feedback/EmptyState";
export { ErrorState } from "@/components/common/feedback/ErrorState";
export { LoadingState } from "@/components/common/feedback/LoadingState";
export { ProblemMessage } from "@/components/common/feedback/ProblemMessage";
export { FormField, SwitchField } from "@/components/common/form/FormField";
export { PageHeader } from "@/components/common/layout/PageHeader";
export { RequireRole } from "@/components/common/layout/RequireRole";
export { Section } from "@/components/common/layout/Section";
export { StatusBadge, type StatusTone } from "@/components/common/status/StatusBadge";
export { Badge } from "@/components/ui/badge";
export { Button } from "@/components/ui/button";
export { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
export { Input } from "@/components/ui/input";
export { NativeSelect } from "@/components/ui/native-select";
export { Textarea } from "@/components/ui/textarea";

export { useDocumentTitle } from "@/hooks/use-document-title";
export { useSession } from "@/hooks/use-session";
export { countOf, formatDate, formatDateTime, sentenceList } from "@/lib/format";
export { hasRole, ROLE_LABELS, type Role } from "@/lib/roles";
export { basePath, registryBaseUrl } from "@/lib/base-path";
export { authorityPath } from "@/lib/paths";
export { ApiError, type Problem } from "@/services/api-error";
export { hostRequest, type HostRequest } from "@/services/host-request";
