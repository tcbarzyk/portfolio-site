interface Point {
  x: number;
  y: number;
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
