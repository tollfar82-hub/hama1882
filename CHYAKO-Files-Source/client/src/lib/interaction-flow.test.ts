import { describe, expect, it } from "vitest";
import { advanceInteractionClick, completeInteractionHold, createInteractionStageState } from "./interaction-flow";

describe("exclusive full cyber activation", () => {
  it("keeps normal clicks below stage four", () => {
    let state = createInteractionStageState();
    state = advanceInteractionClick(state);
    state = advanceInteractionClick(state);
    state = advanceInteractionClick(state);
    state = advanceInteractionClick(state);
    expect(state).toEqual({ stage: 3, fullActivation: false });
  });

  it("activates the full fourth stage only when the hold completes", () => {
    expect(completeInteractionHold()).toEqual({ stage: 4, fullActivation: true });
  });
});
