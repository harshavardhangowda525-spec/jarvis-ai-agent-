/** Bridge lanes: website builds may use all but one slot, so chat always has one. Pure (tested). */
export function laneCanRun(running, max, build) { return running < (build && max > 1 ? max - 1 : max); }
