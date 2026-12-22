/**
 * Why the plot renderer could not start: the browser gave no WebGL2 context,
 * or the driver rejected the shaders. Either way nothing can be drawn, so an
 * explanation replaces the blank canvas.
 * @typedef {"no-webgl2" | "shader"} RenderFailure
 */

/** @typedef {(failure: RenderFailure) => void} RenderFailureListener */
