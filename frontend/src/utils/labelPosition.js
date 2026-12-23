/**
 * Compute local X coordinate (inside a node group [0, nodeWidth]) for a centered
 * team label that "rubber-bands" to stay inside the horizontal viewport on long
 * nodes, without ever overflowing the node's left or right bounds.
 *
 * @param {Object} params
 * @param {number} params.nodeX - Node left edge in world coordinates
 * @param {number} params.nodeWidth - Node width in world coordinates
 * @param {number} params.labelWidth - Estimated label width in world coordinates
 * @param {{x: number, k: number}} params.transform - Current D3 zoom transform
 * @param {number} params.containerWidth - Viewport width in screen pixels
 * @param {number} [params.edgePaddingPx=8] - Screen-pixel padding from viewport edges
 * @returns {number} Clamped local X coordinate inside [0, nodeWidth]
 */
export function computeClampedLabelX({
  nodeX,
  nodeWidth,
  labelWidth = 0,
  transform = { x: 0, k: 1 },
  containerWidth = 0,
  edgePaddingPx = 8,
}) {
  const defaultLocalX = nodeWidth / 2;
  if (!Number.isFinite(nodeWidth) || nodeWidth <= 0 || !Number.isFinite(containerWidth) || containerWidth <= 0) {
    return defaultLocalX;
  }

  const k = Math.max(transform.k || 1, 1e-6);
  const paddingWorld = edgePaddingPx / k;
  const halfLabel = labelWidth / 2 + paddingWorld;

  // Node narrower than the label + padding: keep centered
  if (halfLabel * 2 >= nodeWidth) {
    return defaultLocalX;
  }

  const viewLeft = -transform.x / k;
  const viewRight = (containerWidth - transform.x) / k;
  const visLocalLeft = viewLeft - nodeX;
  const visLocalRight = viewRight - nodeX;

  // Node fully visible in viewport: keep dead center
  if (visLocalLeft <= 0 && visLocalRight >= nodeWidth) {
    return defaultLocalX;
  }

  const nodeMinLocal = halfLabel;
  const nodeMaxLocal = nodeWidth - halfLabel;

  const visMinLocal = visLocalLeft + halfLabel;
  const visMaxLocal = visLocalRight - halfLabel;

  let desired;
  if (visMinLocal <= visMaxLocal) {
    // Rubber-band the node center into the visible slice of the viewport
    desired = Math.max(visMinLocal, Math.min(visMaxLocal, defaultLocalX));
  } else {
    // Visible slice is narrower than the label: aim for visible slice midpoint
    desired = (visLocalLeft + visLocalRight) / 2;
  }

  // Strictly keep the label inside the node bounds
  return Math.max(nodeMinLocal, Math.min(nodeMaxLocal, desired));
}
