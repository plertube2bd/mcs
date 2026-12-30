/** How the pictures in 3D of all editors of WorldER are turned with the mouse. */
export interface Turn { yaw: number; pitch: number }
/** Set by mcsTexter.3d.inverted. */
let inverted = false;
export function invert3d(on: unknown) { inverted = on === true; }
/** The picture goes as the mouse does, `dx` and `dy` pixels from where it was taken hold of; the other way when it is inverted. */
export function turned(from: Turn, dx: number, dy: number, low: number, high: number): Turn {
  const k = inverted ? -0.008 : 0.008;
  return { yaw: from.yaw + dx * k, pitch: Math.max(low, Math.min(high, from.pitch + dy * k)) };
}
