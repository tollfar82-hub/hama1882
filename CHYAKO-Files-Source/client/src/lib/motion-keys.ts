export type MotionLayer = "cyber" | "lion" | "hold";

export function getMotionLayerKey(layer: MotionLayer, run: number): string {
  if (!Number.isSafeInteger(run) || run < 1) throw new Error("Invalid motion run");
  return `${layer}-${run}`;
}
