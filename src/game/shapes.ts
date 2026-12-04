export interface Point {
  x: number;
  y: number;
}

/** Scale an "r, g, b" color toward black (negative) or white (positive), -1 to 1. */
export function shade(color: string, amount: number): string {
  const target = amount < 0 ? 0 : 255;
  const mixed = color.split(',').map((c) => Math.round(Number(c) + (target - Number(c)) * Math.abs(amount)));
  return `rgb(${mixed.join(', ')})`;
}

/**
 * Draw a rounded slab standing `lift` pixels above the field: its sides first,
 * then the top face. Returns with the top face still traced, ready to outline.
 */
export function raisedPolygon(
  ctx: CanvasRenderingContext2D,
  ground: Point[],
  lift: number,
  radius: number,
  side: string,
  top: string,
): void {
  const raised = (height: number) => ground.map((p) => ({ x: p.x, y: p.y - height }));
  // Stacking copies fills in the sides while keeping the corners rounded
  ctx.fillStyle = side;
  for (let height = 0; height < lift; height += 1.5) {
    roundedPolygon(ctx, raised(height), radius);
    ctx.fill();
  }
  roundedPolygon(ctx, raised(Math.max(lift, 0)), radius);
  ctx.fillStyle = top;
  ctx.fill();
}

/**
 * Trace a convex polygon with rounded corners, ready to fill or stroke. Used for
 * shapes whose corners have been through perspective, where `roundRect` can't help.
 */
export function roundedPolygon(ctx: CanvasRenderingContext2D, corners: Point[], radius: number): void {
  /** The point `radius` away from `from` toward `to`, never past halfway. */
  const inset = (from: Point, to: Point): Point => {
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    const t = length === 0 ? 0 : Math.min(radius / length, 0.5);
    return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
  };

  ctx.beginPath();
  corners.forEach((corner, i) => {
    const entry = inset(corner, corners[(i + corners.length - 1) % corners.length]);
    const exit = inset(corner, corners[(i + 1) % corners.length]);
    ctx.lineTo(entry.x, entry.y);
    ctx.quadraticCurveTo(corner.x, corner.y, exit.x, exit.y);
  });
  ctx.closePath();
}
