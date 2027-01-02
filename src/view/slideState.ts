// How the slope over the Lodge stands (view/slideView.ts writes it every frame from the match clock, the mountain's shader in
// env/tundra.ts reads it): how far the crack across the start zone has opened (0..1), how much of the slab under it is gone (1: just
// slid, 0: snowed in again), how fresh the slide's track below is, and the clock.
import * as THREE from "three";
export const SLOPE = { value: new THREE.Vector4(0, 0, 0, 0) };
