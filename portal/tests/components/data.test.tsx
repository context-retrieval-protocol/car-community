import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { type DataColumn, DataTable } from "@/components/common/data/DataTable";
import { ListFooter } from "@/components/common/data/ListFooter";
import { EmptyState } from "@/components/common/feedback/EmptyState";
import { ErrorState } from "@/components/common/feedback/ErrorState";
import { LoadingState } from "@/components/common/feedback/LoadingState";
import { ApiError } from "@/services/api-error";

interface Row {
  id: string;
  name: string;
  kind: string;
}
const columns: DataColumn<Row>[] = [
  { id: "name", header: "Name", width: "60%", cell: (row) => row.name },
  { id: "kind", header: "Kind", cell: (row) => row.kind },
];

describe("DataTable", () => {
  it("renders the header, then one row per item with the first cell as the row header", () => {
    render(<DataTable label="Things" columns={columns} rows={[{ id: "a", name: "Alpha", kind: "One" }, { id: "b", name: "Beta", kind: "Two" }]} rowKey={(row) => row.id} />);
    const table = screen.getByRole("table", { name: "Things" });
    expect(within(table).getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual(["Name", "Kind"]);
    expect(within(table).getAllByRole("rowheader").map((cell) => cell.textContent)).toEqual(["Alpha", "Beta"]);
    expect(within(table).getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["One", "Two"]);
    expect(within(table).getByRole("columnheader", { name: "Name" })).toHaveStyle({ width: "60%" });
    expect(screen.getByRole("region", { name: "Things" })).toHaveAttribute("tabindex", "0");
  });

  it("shows the empty state when there are no rows", () => {
    render(<DataTable label="Things" columns={columns} rows={[]} rowKey={(row) => row.id} empty={<p>Nothing here</p>} />);
    expect(screen.getByText("Nothing here")).toBeInTheDocument();
  });
});

describe("ListFooter", () => {
  it("states the count and completeness, the order note, and pages on request", () => {
    const onLoadMore = vi.fn();
    render(<ListFooter count="6 authorities" completeness="complete" hasMore isLoadingMore={false} onLoadMore={onLoadMore} orderNote="Sorted by name." />);
    expect(screen.getByText("6 authorities. Complete result.")).toBeInTheDocument();
    expect(screen.getByText("Sorted by name.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(onLoadMore).toHaveBeenCalledOnce();
  });

  it("says when the result is partial, and offers no more when there is none", () => {
    render(<ListFooter count="2 domains" completeness="partial" hasMore={false} isLoadingMore={false} onLoadMore={() => undefined} />);
    expect(screen.getByText(/Partial result/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("cannot be pressed twice while the next page loads", () => {
    render(<ListFooter count="x" completeness="complete" hasMore isLoadingMore onLoadMore={() => undefined} />);
    expect(screen.getByRole("button", { name: "Loading" })).toBeDisabled();
  });
});

describe("feedback states", () => {
  it("EmptyState shows its title, explanation and action", () => {
    render(<EmptyState title="No authorities match" description="Change the search." action={<button type="button">Clear filters</button>} />);
    expect(screen.getByText("No authorities match")).toBeInTheDocument();
    expect(screen.getByText("Change the search.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Clear filters" })).toBeInTheDocument();
  });

  it("ErrorState shows what the registry said and retries", () => {
    const onRetry = vi.fn();
    render(<ErrorState error={new ApiError(429, { title: "Too many requests", detail: "Try again in 30 seconds." })} onRetry={onRetry} />);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Too many requests");
    expect(alert).toHaveTextContent("Try again in 30 seconds.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("ErrorState falls back to a plain message for other errors", () => {
    render(<ErrorState error={new Error("boom")} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong.");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("LoadingState is a labelled status", () => {
    render(<LoadingState label="Loading authorities" />);
    expect(screen.getByRole("status", { name: "Loading authorities" })).toBeInTheDocument();
  });
});
