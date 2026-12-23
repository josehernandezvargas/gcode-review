import type { Issue, IssueSpot } from './types';

/**
 * Where to show an issue when only part of the print is on screen: moves
 * before `visibleMoves`, on layers from `fromLayer` up. The worst point if it
 * is showing, else the last place the problem reaches within the slice, else
 * null (the problem isn't in this slice).
 */
export function visibleSpot(issue: Issue, visibleMoves: number, fromLayer: number): IssueSpot | null {
  if (issue.moveIndex < visibleMoves && issue.layerIndex >= fromLayer) return issue;
  const spots = issue.spots;
  if (!spots) return null;
  // Spots are in move order, so also in layer order: find the last one laid, then see if it is in range.
  let lo = 0;
  let hi = spots.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (spots[mid].moveIndex < visibleMoves) lo = mid + 1;
    else hi = mid;
  }
  const last = lo > 0 ? spots[lo - 1] : null;
  return last && last.layerIndex >= fromLayer ? last : null;
}
