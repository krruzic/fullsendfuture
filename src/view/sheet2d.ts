// A 2D canvas that is painted once or twice and then only read, as a texture. By default the browser paints on the graphics
// card, with up to 8 samples a pixel: for HIRISE's 2048 x 16384 signs a surface of 1.2 GB, while the arena is loading. Where
// one allocation may not be that large (over 1 GB in ANGLE on Vulkan) the browser takes it for "out of memory" and starts
// its graphics process again, and every WebGL context is lost with it. So the large sheets are painted by the processor.
export function sheet2d(cv: HTMLCanvasElement): CanvasRenderingContext2D {
  return cv.getContext("2d", { willReadFrequently: true })!;
}
