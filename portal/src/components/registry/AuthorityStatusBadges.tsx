import { StatusBadge } from "@/components/common/status/StatusBadge";
import { OPERATION, REGISTRATION } from "@/lib/registry-labels";
import type { OperationStatus, RegistrationStatus } from "@/services/registry.service";

export function RegistrationBadge({ status }: { status: RegistrationStatus }) {
  return <StatusBadge {...REGISTRATION[status]} />;
}

export function OperationBadge({ status }: { status: OperationStatus }) {
  return <StatusBadge {...OPERATION[status]} />;
}
