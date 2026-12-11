import { describe, expect, it } from "vitest";
import { FOLDER_MIME, GOOGLE_DOC_MIME, driveIdFromLink, pickLinkFiles } from "./drive-picker-model";
import { documentCategoryFor, QUESTION_SOURCE_KINDS } from "./fund-doc-extract-model";

describe("setup Google links", () => {
  it("reads file, Doc and folder links and rejects others", () => {
    expect(driveIdFromLink("https://drive.google.com/file/d/1AbCdEfGhIjK/view")).toEqual({ id: "1AbCdEfGhIjK", kind: "file" });
    expect(driveIdFromLink("https://docs.google.com/document/d/1AbCdEfGhIjK/edit")).toEqual({ id: "1AbCdEfGhIjK", kind: "file" });
    expect(driveIdFromLink("https://drive.google.com/drive/folders/1AbCdEfGhIjK")).toEqual({ id: "1AbCdEfGhIjK", kind: "folder" });
    expect(driveIdFromLink("https://example.com/x")).toBeNull();
  });
  it("caps folder files and skips unreadable ones", () => {
    const files = [
      { name: "sub", mimeType: FOLDER_MIME },
      { name: "a.pdf", mimeType: "application/pdf", size: "100" },
      { name: "b", mimeType: GOOGLE_DOC_MIME },
      { name: "c.xlsx", mimeType: "application/vnd.ms-excel" },
      { name: "d.pdf", mimeType: "application/pdf", size: "100" },
    ];
    const r = pickLinkFiles(files, 2);
    expect(r.ok.map((f) => f.name)).toEqual(["a.pdf", "b"]);
    expect(r.skipped.map((f) => f.name)).toEqual(["c.xlsx", "d.pdf"]);
  });
  it("files questionnaires and marks them as question sources", () => {
    expect(documentCategoryFor("questionnaire")).toBe("other");
    expect(QUESTION_SOURCE_KINDS).toContain("questionnaire");
    expect(documentCategoryFor("ein_letter")).toBeNull();
  });
});
