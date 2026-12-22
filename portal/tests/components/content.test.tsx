import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CodeBlock } from "@/components/common/content/CodeBlock";
import { CopyBox } from "@/components/common/content/CopyBox";
import { CopyButton } from "@/components/common/content/CopyButton";
import { FieldList } from "@/components/common/content/FieldList";
import { JsonViewer } from "@/components/common/content/JsonViewer";

const writeText = vi.fn<(text: string) => Promise<void>>();

beforeEach(() => {
  writeText.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
});
afterEach(() => vi.useRealTimers());

describe("FieldList", () => {
  it("pairs each label with its value in a description list", () => {
    const { container } = render(<FieldList fields={[{ label: "Transport", value: "Streamable HTTP" }, { label: "Serves", value: "This authority only" }]} />);
    const terms = [...container.querySelectorAll("dt")].map((term) => term.textContent);
    const values = [...container.querySelectorAll("dd")].map((value) => value.textContent);
    expect(terms).toEqual(["Transport", "Serves"]);
    expect(values).toEqual(["Streamable HTTP", "This authority only"]);
  });
});

describe("CopyButton", () => {
  it("copies the text, says so, then goes back to its label", async () => {
    vi.useFakeTimers();
    render(<CopyButton text="https://registry.test/mcp" label="Copy address" />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Copy address" })));
    expect(writeText).toHaveBeenCalledWith("https://registry.test/mcp");
    expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(2000));
    expect(screen.getByRole("button", { name: "Copy address" })).toBeInTheDocument();
  });

  it("says when the clipboard refuses", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    render(<CopyButton text="x" />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Copy" })));
    expect(screen.getByRole("button", { name: "Copy failed" })).toBeInTheDocument();
  });
});

describe("CopyBox", () => {
  it("shows the value and copies it", async () => {
    render(<CopyBox value="https://registry.test/mcp" label="Copy address" />);
    expect(screen.getByText("https://registry.test/mcp")).toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Copy address" })));
    expect(writeText).toHaveBeenCalledWith("https://registry.test/mcp");
  });
});

describe("CodeBlock", () => {
  it("keeps the text as written and can be reached by keyboard to scroll", () => {
    render(<CodeBlock label="Configuration">{"{\n  \"a\": 1\n}"}</CodeBlock>);
    const block = screen.getByLabelText("Configuration");
    expect(block.tagName).toBe("PRE");
    expect(block.textContent).toBe("{\n  \"a\": 1\n}");
    expect(block).toHaveAttribute("tabindex", "0");
  });
});

describe("JsonViewer", () => {
  it("shows the document indented, copies it whole and downloads it under the file name", async () => {
    const value = { authorityId: "urn:car:acme.example:architecture", version: "4" };
    const created: HTMLAnchorElement[] = [];
    const createElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
      const element = createElement(tag);
      if (tag === "a") {
        vi.spyOn(element as HTMLAnchorElement, "click").mockImplementation(() => undefined);
        created.push(element as HTMLAnchorElement);
      }
      return element;
    });
    URL.createObjectURL = vi.fn(() => "blob:cad");
    URL.revokeObjectURL = vi.fn();

    render(<JsonViewer value={value} fileName="architecture-v4.json" description="The description agents receive." />);
    const text = JSON.stringify(value, null, 2);
    expect(screen.getByLabelText("architecture-v4.json").textContent).toBe(text);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Copy" })));
    expect(writeText).toHaveBeenCalledWith(text);
    fireEvent.click(screen.getByRole("button", { name: "Download" }));
    expect(created[0]?.download).toBe("architecture-v4.json");
    expect(created[0]?.click).toHaveBeenCalled();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:cad");
    vi.restoreAllMocks();
  });
});
