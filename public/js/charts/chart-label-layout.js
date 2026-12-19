/**
 * Select chart annotations that fit without covering labels already placed.
 * Candidates should include bounds { left, top, right, bottom } and may set
 * priority and index to control which labels are kept.
 */
export function selectNonOverlappingChartLabels(
    candidates,
    { occupiedBounds = [], gap = 3 } = {}
) {
    const accepted = [];
    const rankedCandidates = [...(candidates || [])].sort(
        (a, b) =>
            (Number(b.priority) || 0) - (Number(a.priority) || 0) ||
            (Number(a.index) || 0) - (Number(b.index) || 0)
    );
    const overlaps = (left, right) =>
        left.left < right.right + gap &&
        left.right + gap > right.left &&
        left.top < right.bottom + gap &&
        left.bottom + gap > right.top;

    rankedCandidates.forEach((candidate) => {
        if (!candidate?.bounds) return;
        if (
            occupiedBounds.some((bounds) => overlaps(candidate.bounds, bounds)) ||
            accepted.some((item) => overlaps(candidate.bounds, item.bounds))
        ) {
            return;
        }
        accepted.push(candidate);
    });

    return accepted.sort((a, b) => (Number(a.index) || 0) - (Number(b.index) || 0));
}
