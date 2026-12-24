import { type QueryKey, useInfiniteQuery } from "@tanstack/react-query";
import type { Page } from "@/services/registry.service";

export interface PagedResult<T> {
  items: T[];
  total: number | undefined;
  /** Partial when any page the registry sent was partial. */
  completeness: "complete" | "partial";
  /** Every warning the registry sent with any page, once. */
  warnings: string[];
  hasMore: boolean;
  loadMore: () => void;
  isLoadingMore: boolean;
  isPending: boolean;
  error: unknown;
  refetch: () => void;
}

/** Reads a cursor-paged list operation page by page: the first page on mount, the next on loadMore. */
export function usePagedQuery<T>(queryKey: QueryKey, fetchPage: (cursor: string | undefined) => Promise<Page<T>>, enabled = true): PagedResult<T> {
  const query = useInfiniteQuery({
    queryKey,
    enabled,
    queryFn: ({ pageParam }) => fetchPage(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor,
  });
  const pages = query.data?.pages ?? [];
  return {
    items: pages.flatMap((page) => page.items),
    total: pages[0]?.total,
    completeness: pages.some((page) => page.completeness === "partial") ? "partial" : "complete",
    warnings: [...new Set(pages.flatMap((page) => page.warnings ?? []))],
    hasMore: query.hasNextPage,
    loadMore: () => void query.fetchNextPage(),
    isLoadingMore: query.isFetchingNextPage,
    isPending: query.isPending,
    error: query.error,
    refetch: () => void query.refetch(),
  };
}
