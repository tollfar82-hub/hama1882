import { nextInteractionPhase } from "./interaction-utils";

export type InteractionStageState = {
  stage: number;
  fullActivation: boolean;
};

export function createInteractionStageState(): InteractionStageState {
  return { stage: 1, fullActivation: false };
}

export function advanceInteractionClick(state: InteractionStageState): InteractionStageState {
  return { stage: nextInteractionPhase(state.stage, 3), fullActivation: false };
}

export function completeInteractionHold(): InteractionStageState {
  return { stage: 4, fullActivation: true };
}
