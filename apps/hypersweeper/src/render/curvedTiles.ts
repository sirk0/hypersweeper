import {
  DataTexture,
  DoubleSide,
  FloatType,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  BufferAttribute,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NearestFilter,
  RGBAFormat,
  Vector2,
  type Material,
} from "three";
import type { Vertex } from "@tiling/geometry";
import type { CellProfile, CellStyle } from "./cellStyle";
import { discUnmap, type Cx, type DiscView } from "./disc";
import {
  DISC_HEAD,
  FRAG_COLOR,
  MOTION_ROW,
  type DiscUniforms,
  type MotionUniforms,
} from "./motionShader";

// The tiles of a board drawn in the Poincaré disc, with edges that are really
// curved. `PolygonBoard` cuts a tile out of triangles, so a geodesic edge is a
// few chords and shows its kinks as soon as it is magnified. Here a tile is one
// small polygon laid over it, and the fragment shader works out, per pixel, how
// far the pixel is from each of the tile's edges in the hyperbolic plane. The
// outline, the gap, the bevel, the rounded corners and the shadow are all read
// off that distance, so they are exact at any zoom and wherever the pan has
// carried the tile, and a tile costs a dozen vertices however it is cut.
//
// Each tile is measured in a frame of its own, with its centre at 0: the pixel
// is carried there by one Möbius map (the view's, composed with the tile's
// place). On the hyperboloid a geodesic is a plane through the origin, so the
// signed distance to it is asinh of one dot product with the plane's unit
// normal; those normals are the texture `tileTexture` fills.

/** The boards drawn this way, on trial against the chord-cut drawing the others
 * still get: the first one tried, then the heaviest. Those are the six the
 * chords cost most vertices (five closed surfaces' patches and {9,3}),
 * Macbeath's surface, and 3.16.16, whose sixteen edges a tile are the most a
 * pixel is ever measured against. */
export const CURVED_MODES: ReadonlySet<string> = new Set([
  "hyperbolic54",
  "triplet",
  "bolza",
  "dyck",
  "bring",
  "quartic",
  "macbeath",
  "hyperbolic93",
  "hyperbolic31616",
]);

type V3 = readonly [number, number, number];

/** One tile as the shader measures it, in its own frame (centre at 0). */
export interface CurvedTile {
  /** The tile's centre in the board's disc. */
  readonly center: Cx;
  /** Each edge's geodesic as a unit normal (nx, ny, nt), positive inside. */
  readonly edges: readonly V3[];
  /** Hyperbolic distance from the centre to the nearest edge: what the
   * profile's insets are fractions of. */
  readonly inradius: number;
  /** Mean corner distance, Euclidean in the tile's frame: what the profile's
   * heights are fractions of. */
  readonly radius: number;
  /** The same frame's distance to the nearest edge. */
  readonly flatInradius: number;
  /** The farthest corner in that frame. */
  readonly reach: number;
  /** The radius of the circle that rounds its tightest corner, per unit of the
   * share of the shortest edge the rounding may take. */
  readonly bend: number;
  /** How much farther the second nearest edge is than the nearest, at the
   * middle of an edge, where that is least. */
  readonly mitre: number;
}

const lift = ([x, y]: Cx): V3 => {
  const d = 1 - x * x - y * y;
  return [(2 * x) / d, (2 * y) / d, (2 - d) / d];
};

/** The point of the disc the corners balance about in the hyperbolic plane. */
export function hyperbolicCentre(corners: readonly Cx[]): Cx {
  let [x, y, t] = [0, 0, 0];
  for (const c of corners) {
    const v = lift(c);
    x += v[0];
    y += v[1];
    t += v[2];
  }
  const n = Math.sqrt(t * t - x * x - y * y);
  return [x / (t + n), y / (t + n)];
}

/** Signed hyperbolic distance from `z` (tile frame) to an edge. */
export function edgeDistance(z: Cx, n: V3): number {
  const v = lift(z);
  return Math.asinh(v[0] * n[0] + v[1] * n[1] - v[2] * n[2]);
}

/** Measure a tile from its corners in the board's disc. */
export function curvedTile(corners: readonly Cx[]): CurvedTile {
  const center = hyperbolicCentre(corners);
  const frame: DiscView = { c: center, rot: [1, 0] };
  const local = corners.map((p) => toFrame(frame, p));
  const edges = local.map((p, i): V3 => {
    const a = lift(p);
    const b = lift(local[(i + 1) % local.length]!);
    // the Minkowski cross product: orthogonal to both ends
    let n: V3 = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[1] * b[0] - a[0] * b[1]];
    const len = Math.sqrt(n[0] ** 2 + n[1] ** 2 - n[2] ** 2) * (n[2] > 0 ? -1 : 1);
    n = [n[0] / len, n[1] / len, n[2] / len];
    return n;
  });
  const inradius = Math.min(...edges.map((n) => edgeDistance([0, 0], n)));
  const radii = local.map((p) => Math.hypot(p[0], p[1]));
  const gap = (a: Cx, b: Cx): number => {
    const w = toFrame({ c: a, rot: [1, 0] }, b);
    return 2 * Math.atanh(Math.hypot(w[0], w[1]));
  };
  const n = edges.length;
  const edge = Math.min(...local.map((p, i) => gap(p, local[(i + 1) % n]!)));
  // A circle tangent to both sides of a corner of angle A, a distance L along
  // each, has radius L tan(A / 2); and -cos A is the normals' product.
  const tangent = Math.min(
    ...edges.map((a, i) => {
      const b = edges[(i + 1) % n]!;
      const c = a[0] * b[0] + a[1] * b[1] - a[2] * b[2];
      return Math.sqrt((1 + c) / (1 - c));
    }),
  );
  const mitre = Math.min(
    ...local.flatMap((p, i) => {
      const mid = hyperbolicCentre([p, local[(i + 1) % n]!]);
      return [edges[(i + 1) % n]!, edges[(i + n - 1) % n]!].map((e) => edgeDistance(mid, e));
    }),
  );
  return {
    center,
    edges,
    inradius,
    radius: radii.reduce((s, r) => s + r, 0) / radii.length,
    flatInradius: Math.tanh(inradius / 2),
    reach: Math.max(...radii),
    bend: edge * tangent,
    mitre,
  };
}

function toFrame(v: DiscView, z: Cx): Cx {
  // the inverse of the translation taking 0 to v.c
  return discUnmap({ c: [-v.c[0], -v.c[1]], rot: v.rot }, z);
}

/** Texels before a tile's edges in its row of the tile texture. */
const HEAD_TEXELS = 3;

function floatTexture(width: number, height: number): { tex: DataTexture; data: Float32Array } {
  const data = new Float32Array(width * height * 4);
  const tex = new DataTexture(data, width, height, RGBAFormat, FloatType);
  tex.minFilter = tex.magFilter = NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return { tex, data };
}

/** A chord-cut corner is a parabola between two points `round` of an edge from
 * the corner; the circle here that looks as tight has a smaller radius. */
const ARC_CORNER = 0.7;

/** How wide a soft cut's mitre is eased over, in tile inradii. */
const MITRE = 0.12;

/** The least roughness a soft cut is lit with. Its shoulders turn through every
 * angle, so at the glossy finish the key light found one hairline of each to
 * glare in; chords had only a few facets, and mostly missed. */
const SOFT_ROUGHNESS = 0.42;

const HULL_SIDES = 8;

/** The hull every tile is drawn over: a regular polygon round the unit circle. */
function hull(cells: readonly number[]): InstancedBufferGeometry {
  const geometry = new InstancedBufferGeometry();
  const r = 1 / Math.cos(Math.PI / HULL_SIDES);
  const at = (k: number): number[] => {
    const a = (2 * Math.PI * k) / HULL_SIDES;
    return [r * Math.cos(a), r * Math.sin(a), 0];
  };
  const points: number[] = [];
  for (let k = 1; k < HULL_SIDES - 1; k++) points.push(...at(0), ...at(k), ...at(k + 1));
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(points), 3));
  geometry.setAttribute("aCell", new InstancedBufferAttribute(Float32Array.from(cells), 1));
  geometry.instanceCount = cells.length;
  return geometry;
}

const glf = (x: number): string => {
  const s = String(Number(x.toFixed(6)));
  return /[.e]/.test(s) ? s : `${s}.0`;
};

/** A cut's profile as a GLSL function of how far in from the outline a pixel
 * is: height and brightness, straight between the loops as the triangles of
 * the chord-cut boards are. */
function profileGlsl(
  name: string,
  loops: CellProfile["closed"],
  gap: number,
  shade: CellStyle["shade"],
): string {
  const tone = (k: number): number =>
    shade ? shade.rim + ((shade.center - shade.rim) * k) / loops.length : 1;
  const stops = [
    ...loops.map((l, k) => ({ at: l.inset, height: l.height, tone: tone(k) })),
    { at: 1 - gap, height: loops[loops.length - 1]!.height, tone: tone(loops.length) },
  ];
  const lines = stops.slice(1).map((s, k) => {
    const p = stops[k]!;
    const v = (q: typeof s): string => `vec2(${glf(q.height)}, ${glf(q.tone)})`;
    return `  if (t < ${glf(s.at)}) return mix(${v(p)}, ${v(s)}, clamp((t - ${glf(p.at)}) / ${glf(s.at - p.at)}, 0.0, 1.0));`;
  });
  const last = stops[stops.length - 1]!;
  return `vec2 ${name}(float t) {\n${lines.join("\n")}\n  return vec2(${glf(last.height)}, ${glf(last.tone)});\n}\n`;
}

type Layer = "open" | "shadow" | "closed";

const vertHead = (): string => /* glsl */ `
attribute float aCell;
uniform sampler2D uMotion;
uniform sampler2D uCellGeo;
uniform sampler2D uTile;
uniform sampler2D uTileColor;
uniform float uLiftScale;
uniform vec2 uDown;
varying vec2 vDisc;
flat varying vec4 vPlace;
flat varying vec4 vPose;
flat varying vec4 vMeasure;
flat varying vec3 vTone;
flat varying ivec2 vCell;
flat varying vec2 vEase;
${DISC_HEAD}
`;

/** Lay the hull over the tile. A hyperbolic circle round the tile's centre is
 * drawn as a Euclidean circle wherever the view carries it, so the hull is a
 * polygon round that circle, and always covers the tile. */
const vertBody = (layer: Layer, shadow: CellStyle["shadow"]): string => /* glsl */ `
{
  int ci = int(aCell + 0.5);
  ivec2 mt = ivec2(ci % ${MOTION_ROW}, ci / ${MOTION_ROW});
  vec4 mo = texelFetch(uMotion, mt, 0);
  float exempt = texelFetch(uCellGeo, ivec2((ci * 2 + 1) % ${MOTION_ROW}, (ci * 2 + 1) / ${MOTION_ROW}), 0).w;
  vec4 h0 = texelFetch(uTile, ivec2(0, ci), 0);
  vec4 h1 = texelFetch(uTile, ivec2(1, ci), 0);
  vec4 h2 = texelFetch(uTile, ivec2(2, ci), 0);
  vec4 tone = texelFetch(uTileColor, mt, 0);
  float grown = mo.y * max(0.2, 1.0 + mo.x * uLiftScale);
  vec2 b = h0.xy;
  vec2 wc = discMap(b);
  // the turn the view gives the tile's frame
  vec2 cb = discMul(vec2(uDiscC.x, -uDiscC.y), b);
  vec2 qc = vec2(1.0 - cb.x, cb.y);
  vec2 turn = discMul(uDiscRot, discMul(qc, qc) / dot(qc, qc));
  float ww = dot(wc, wc);
  float rho = min(0.97, h1.w * ${layer === "shadow" ? `${glf(1 + (shadow?.spread ?? 0))} * ` : ""}max(grown, 0.0));
  float den = 1.0 - ww * rho * rho;
  vec2 shift = ${layer === "shadow" ? `uDown * (h1.x * ${glf(shadow?.offset ?? 0)} * (1.0 - ww))` : "vec2(0.0)"};
  vec2 at = wc * (1.0 - rho * rho) / den + position.xy * (rho * (1.0 - ww) / den);
  bool mine = tone.w ${layer === "open" ? "> 0.5" : "< 0.5"} && grown > 0.001 && ww <= uDiscClip * uDiscClip;
  vDisc = at;
  vPlace = vec4(wc, turn);
  vPose = vec4(cos(mo.w), sin(mo.w), grown, 1.0 - exempt);
  vMeasure = vec4(h0.w, h1.x / h1.y, h1.z, h0.z);
  vTone = tone.rgb;
  vCell = ivec2(ci, int(h0.z + 0.5));
  vEase = h2.xy;
  // the wrong pass for this tile: every corner on one point, nothing drawn
  transformed = vec3(uDisc.xy + (mine ? at + shift : wc) * uDisc.z, 0.0);
}
`;

const fragHead = (style: CellStyle): string => /* glsl */ `
uniform sampler2D uTile;
uniform float uDesat;
uniform mat3 normalMatrix;
varying vec2 vDisc;
flat varying vec4 vPlace;
flat varying vec4 vPose;
flat varying vec4 vMeasure;
flat varying vec3 vTone;
flat varying ivec2 vCell;
flat varying vec2 vEase;
vec3 tileNormal = vec3(0.0, 0.0, 1.0);
vec2 cMul(vec2 a, vec2 b) { return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
vec2 cDiv(vec2 a, vec2 b) { return vec2(a.x * b.x + a.y * b.y, a.y * b.x - a.x * b.y) / dot(b, b); }

${profileGlsl("closedAt", style.flat.closed, style.flat.gap, style.shade)}
${profileGlsl("openAt", style.flat.open, style.flat.gap, style.openShade ?? style.shade)}

/** How far in from the edges this pixel is, in tile inradii (x: 0 on the edge,
 * 1 at the centre), measured from the line \`base\` in with corners of radius
 * \`bend\` past it; the way in, as drawn (yz); and the width of a pixel (w). */
vec4 tileField(float base, float bend, float hidden) {
  vec2 wc = vPlace.xy;
  vec2 turn = vPlace.zw;
  // the pixel in the tile's own frame, its motion undone
  vec2 cw = cMul(vec2(wc.x, -wc.y), vDisc);
  vec2 zeta = cDiv(vDisc - wc, vec2(1.0 - cw.x, -cw.y));
  vec2 z = cMul(vec2(turn.x, -turn.y), zeta);
  z = vec2(z.x * vPose.x + z.y * vPose.y, z.y * vPose.x - z.x * vPose.y) / vPose.z;
  // under the tile's own face, which is drawn over this
  if (dot(z, z) < hidden) return vec4(-1e9, 0.0, 0.0, 1.0);
  float rr = min(dot(z, z), 0.998);
  float inv = 1.0 / (1.0 - rr);
  float d1 = 1e9;
  float d2 = 1e9;
  vec2 g1 = vec2(0.0);
  vec2 g2 = vec2(0.0);
  for (int i = 0; i < vCell.y; i++) {
    vec3 e = texelFetch(uTile, ivec2(${HEAD_TEXELS} + i, vCell.x), 0).xyz;
    float s = (2.0 * dot(z, e.xy) - (1.0 + rr) * e.z) * inv;
    vec2 g = e.xy + z * (s - e.z);
    if (s < d1) { d2 = d1; g2 = g1; d1 = s; g1 = g; }
    else if (s < d2) { d2 = s; g2 = g; }
  }
  g1 = normalize(g1);
  g2 = normalize(g2);
  float f1 = asinh(d1) / vMeasure.x;
  float f2 = asinh(d2) / vMeasure.x;
  float f = f1;
  vec2 g = g1;
  float p1 = base + bend - f1;
  float p2 = base + bend - f2;
  // Past the circle's centre along both normals the outline is the circle:
  // (a, b) are the pixel's coordinates from there, along the two of them.
  float c = clamp(dot(g1, g2), -0.96, 0.96);
  float b = max(p2 - c * p1, 0.0) / (1.0 - c * c);
  float a = p1 - c * b;
  if (p1 > 0.0 && b > 0.0) {
    f = base + bend - sqrt(max(a * a + b * b + 2.0 * a * b * c, 0.0));
    g = normalize(g1 * a + g2 * b);
  }
${
  style.round
    ? `  // Two shoulders meeting at a corner turn into each other, not at a crease.
  if (p1 <= 0.0) { a = 0.0; b = 0.0; }
  g = normalize(
    g1 * (a + ${glf(MITRE)}) +
    g2 * (b + ${glf(MITRE)} * clamp(1.0 - (f2 - f1) / vEase.x, 0.0, 1.0)));`
    : ""
}
  // the tile's frame turns as it is carried into the view
  g = vec2(g.x * vPose.x - g.y * vPose.y, g.x * vPose.y + g.y * vPose.x);
  vec2 q = cMul(vec2(wc.x, -wc.y), zeta) + vec2(1.0, 0.0);
  q.y = -q.y;
  g = cMul(cMul(g, turn), cMul(q, q) / dot(q, q));
  // vDisc runs straight across the screen, so its step is a pixel everywhere
  float px = length(vec2(dFdx(vDisc.x), dFdy(vDisc.x)));
  float wide = px * 2.0 / max(1.0 - dot(vDisc, vDisc), 1e-4) / (vMeasure.x * vPose.z);
  return vec4(f, g, wide);
}
`;

const tileFrag = (style: CellStyle, open: boolean): string => {
  const at = open ? "openAt" : "closedAt";
  // A soft cut's shoulders run into each other; a chamfered one keeps its lines.
  const ease = style.round ? 0.1 : 0;
  return /* glsl */ `
{
  vec4 field = tileField(${glf(style.flat.gap)}, vMeasure.z, 0.0);
  float t = field.x - ${glf(style.flat.gap)};
  float cover = clamp(t / field.w + 0.5, 0.0, 1.0);
  if (cover <= 0.0) discard;
  float span = max(field.w, ${glf(ease)});
  float slope = (${at}(t + 0.5 * span).x - ${at}(t - 0.5 * span).x) / span * vMeasure.y;
  tileNormal = vec3(-field.yz * slope, 1.0);
  diffuseColor.rgb = vTone * ${at}(t).y;
  diffuseColor.a = cover * ${glf(open ? (style.openAlpha ?? 1) : 1)};
  float vExempt = vPose.w;
  ${FRAG_COLOR}
}
`;
};

const shadowFrag = (style: CellStyle): string => {
  const { spread, opacity } = style.shadow!;
  const outer = style.flat.gap - spread;
  return /* glsl */ `
{
  vec4 field = tileField(${glf(outer)}, vMeasure.z + ${glf(spread)}, vEase.y);
  float a = clamp((field.x - ${glf(outer)}) / ${glf(spread * 1.4)}, 0.0, 1.0);
  if (a <= 0.0) discard;
  diffuseColor = vec4(0.0, 0.0, 0.0, a * ${glf(opacity)});
}
`;
};

export class CurvedTiles extends Group {
  readonly tiles: readonly CurvedTile[];
  private readonly gap: number;
  private readonly tones: DataTexture;
  private readonly toneData: Float32Array;
  private readonly down = { value: new Vector2(0, -1) };

  /** `corners` are the tiles' real corners in disc coordinates (y up), and
   * `unseen` those no view ever reaches (`Board.unseen`), which are not drawn. */
  constructor(
    corners: readonly (readonly Cx[])[],
    unseen: ReadonlySet<number>,
    style: CellStyle,
    motion: MotionUniforms,
    disc: DiscUniforms,
  ) {
    super();
    this.gap = style.flat.gap;
    this.tiles = corners.map(curvedTile);
    const most = Math.max(...this.tiles.map((t) => t.edges.length));
    const { tex, data } = floatTexture(HEAD_TEXELS + most, this.tiles.length);
    this.tiles.forEach((t, i) => {
      const at = i * (HEAD_TEXELS + most) * 4;
      const bend = ((style.round ?? 0) * ARC_CORNER * t.bend) / t.inradius;
      // Half way to where the next corner's easing would meet this one's.
      const ease = Math.min(1.5 * MITRE, (0.5 * t.mitre) / t.inradius);
      // The circle at the tile's centre its shadow, cast `offset` away, need
      // not be drawn in: the face covers it.
      const under = Math.max(
        0,
        0.95 * t.flatInradius * (1 - style.flat.gap) - t.radius * (style.shadow?.offset ?? 0),
      );
      data.set([t.center[0], t.center[1], t.edges.length, t.inradius], at);
      data.set([t.radius, t.flatInradius, bend, t.reach], at + 4);
      data.set([ease, under * under], at + 8);
      t.edges.forEach((n, k) => data.set(n, at + 4 * (HEAD_TEXELS + k)));
    });
    const tones = floatTexture(MOTION_ROW, Math.ceil(this.tiles.length / MOTION_ROW));
    this.tones = tones.tex;
    this.toneData = tones.data;

    const uniforms = {
      ...motion,
      ...disc,
      uTile: { value: tex },
      uTileColor: { value: this.tones },
      uDown: this.down,
    };
    const geometry = hull(this.tiles.map((_, i) => i).filter((i) => !unseen.has(i)));
    // Opened tiles, then the shadows that fall on them, then the closed tiles
    // that cast those: nothing needs the depth buffer.
    const layers: Layer[] = style.shadow ? ["open", "shadow", "closed"] : ["open", "closed"];
    layers.forEach((layer, k) => {
      const flags = {
        transparent: true,
        depthTest: false,
        depthWrite: false,
        side: DoubleSide,
      } as const;
      const lit = layer !== "shadow" && !style.unlit;
      const material: Material = lit
        ? new MeshStandardMaterial({
            ...style.material,
            ...(style.round
              ? { roughness: Math.max(SOFT_ROUGHNESS, style.material.roughness) }
              : {}),
            flatShading: true,
            ...flags,
          })
        : new MeshBasicMaterial(flags);
      material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = shader.vertexShader
          .replace("#include <common>", `#include <common>\n${vertHead()}`)
          .replace(
            "#include <begin_vertex>",
            `#include <begin_vertex>\n${vertBody(layer, style.shadow)}`,
          );
        shader.fragmentShader = shader.fragmentShader
          .replace("#include <common>", `#include <common>\n${fragHead(style)}`)
          .replace(
            "#include <color_fragment>",
            layer === "shadow" ? shadowFrag(style) : tileFrag(style, layer === "open"),
          )
          .replace(
            "#include <normal_fragment_maps>",
            "#include <normal_fragment_maps>\nnormal = normalize(normalMatrix * tileNormal);",
          );
      };
      material.customProgramCacheKey = () =>
        `curved:${layer}:${JSON.stringify([style.flat, style.shade, style.openShade, style.shadow, style.round, style.openAlpha])}`;
      const mesh = new Mesh(geometry, material);
      mesh.name = `curved-${layer}`;
      mesh.renderOrder = k * 0.25;
      this.add(mesh);
    });
  }

  /** Paint tile `i`, and say whether it is cut open. */
  setTone(i: number, r: number, g: number, b: number, open: boolean): void {
    this.toneData.set([r, g, b, open ? 1 : 0], i * 4);
    this.tones.needsUpdate = true;
  }

  /** The board is shown turned a quarter: down the screen is +x here. */
  setQuarterTurn(on: boolean): void {
    this.down.value.set(on ? 1 : 0, on ? 0 : -1);
  }

  /** The tile whose drawn face holds `z` (the board's disc as built), or -1. */
  tileAt(z: Cx): number {
    if (z[0] * z[0] + z[1] * z[1] >= 1) return -1;
    return this.tiles.findIndex((t) => {
      const p = toFrame({ c: t.center, rot: [1, 0] }, z);
      return t.edges.every((n) => edgeDistance(p, n) >= this.gap * t.inradius);
    });
  }
}

/** A cell's corners as disc coordinates, from points in mesh units. */
export function discCorners(
  points: readonly Vertex[],
  disc: { x: number; y: number; r: number },
): Cx[] {
  return points.map(([x, y]) => [(x - disc.x) / disc.r, (y - disc.y) / disc.r]);
}
