import { describe, expect, it } from "vitest";

import { ACTIVITY_LABEL_FALLBACK, activityLabel } from "./activity-vocabulary";

/** Revisão do #275, item 3: a passagem entre funis aparecia como "Atividade registrada" na linha do tempo. */
describe("rótulos da passagem entre funis", () => {
  it("origem e destino têm rótulo próprio, não o genérico", () => {
    expect(activityLabel("handoff_out")).toBe("Passou para outro funil");
    expect(activityLabel("handoff_in")).toBe("Chegou de outro funil");
    expect(activityLabel("handoff_in")).not.toBe(ACTIVITY_LABEL_FALLBACK);
  });
});
