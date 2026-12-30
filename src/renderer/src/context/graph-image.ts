/** Everything the stylesheet sets on graph shapes; an image cannot read the page's styles. */
const STYLES = [
  'display',
  'visibility',
  'opacity',
  'fill',
  'fill-opacity',
  'stroke',
  'stroke-width',
  'stroke-dasharray',
  'stroke-linejoin',
  'stroke-opacity',
  'paint-order',
  'vector-effect',
  'font-family',
  'font-size',
  'font-weight',
  'letter-spacing',
  'text-anchor',
] as const;
const SCALE = 2;
const MARGIN = 24;

/** Draw the whole graph, whatever part of it is on screen, as a PNG file. */
export async function graphImage(canvas: SVGSVGElement, background: string): Promise<Uint8Array> {
  // Labels may reach past the drawing area, and vertices can be dragged.
  const box = canvas.getBBox();
  const width = Math.ceil(box.width) + 2 * MARGIN;
  const height = Math.ceil(box.height) + 2 * MARGIN;
  const copy = canvas.cloneNode(true) as SVGSVGElement;
  const originals = canvas.querySelectorAll<SVGElement>('*');
  copy.querySelectorAll<SVGElement>('*').forEach((node, index) => {
    const original = originals[index];
    if (!original) return;
    const computed = getComputedStyle(original);
    for (const name of STYLES) node.style.setProperty(name, computed.getPropertyValue(name));
  });
  copy.setAttribute('viewBox', `${box.x - MARGIN} ${box.y - MARGIN} ${width} ${height}`);
  copy.setAttribute('width', String(width * SCALE));
  copy.setAttribute('height', String(height * SCALE));
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
  await image.decode();
  const target = document.createElement('canvas');
  target.width = width * SCALE;
  target.height = height * SCALE;
  const context = target.getContext('2d');
  if (!context) throw new Error('Canvas unavailable');
  context.fillStyle = background;
  context.fillRect(0, 0, target.width, target.height);
  context.drawImage(image, 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => target.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Image unavailable');
  return new Uint8Array(await blob.arrayBuffer());
}
