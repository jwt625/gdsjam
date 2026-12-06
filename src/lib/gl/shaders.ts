/**
 * GLSL ES 3.00 shaders for the instanced renderer (DevLog-008-02).
 *
 * Coordinates: world DBU, Y-up. Instances carry a relative-to-eye affine
 * (a, b, c, d, tHi, tLo); eye-space DBU * u_scale = CSS px from the view
 * center; CSS px * u_cssToClip = clip space (Y-up, no flip needed).
 */

const INSTANCE_ATTRIBUTES = /* glsl */ `
layout(location = 1) in vec4 i_m;
layout(location = 2) in vec2 i_t;
layout(location = 3) in vec2 i_tl;
uniform float u_scale;
uniform vec2 u_cssToClip;

vec2 toEye(vec2 p) {
	vec2 q = vec2(i_m.x * p.x + i_m.z * p.y, i_m.y * p.x + i_m.w * p.y);
	return (q + i_t) + i_tl;
}
`;

export const FILL_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_pos;
${INSTANCE_ATTRIBUTES}
void main() {
	vec2 css = toEye(a_pos) * u_scale;
	gl_Position = vec4(css * u_cssToClip, 0.0, 1.0);
}
`;

/**
 * Outline: vertex pulling from an RGBA32F edge texture (x0, y0, x1, y1 per
 * texel). Six vertices per edge build a screen-space quad of constant CSS
 * width with square caps.
 */
export const OUTLINE_VS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D u_edges;
uniform int u_texWidth;
uniform float u_halfWidth;
${INSTANCE_ATTRIBUTES}
void main() {
	int edge = gl_VertexID / 6;
	int corner = gl_VertexID - edge * 6;
	vec4 e = texelFetch(u_edges, ivec2(edge % u_texWidth, edge / u_texWidth), 0);
	vec2 s0 = toEye(e.xy) * u_scale;
	vec2 s1 = toEye(e.zw) * u_scale;
	vec2 d = s1 - s0;
	float len = length(d);
	vec2 dir = len > 1e-6 ? d / len : vec2(1.0, 0.0);
	vec2 nrm = vec2(-dir.y, dir.x);
	float t = (corner == 1 || corner == 2 || corner == 4) ? 1.0 : 0.0;
	float side = (corner == 2 || corner == 4 || corner == 5) ? 1.0 : -1.0;
	vec2 css = mix(s0, s1, t) + dir * (t * 2.0 - 1.0) * u_halfWidth + nrm * side * u_halfWidth;
	gl_Position = vec4(css * u_cssToClip, 0.0, 1.0);
}
`;

/**
 * Proxy quads: 4 eye-space DBU corners in ring order (q0 = c0 c1, q1 = c2 c3).
 * Minimum size is applied on the CPU (traversal devicePixelCss).
 */
export const PROXY_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 1) in vec4 i_q0;
layout(location = 2) in vec4 i_q1;
uniform float u_scale;
uniform vec2 u_cssToClip;
void main() {
	// Strip order 0, 1, 3, 2 of the ring c0 c1 c2 c3.
	vec2 p = gl_VertexID == 0 ? i_q0.xy : gl_VertexID == 1 ? i_q0.zw : gl_VertexID == 2 ? i_q1.zw : i_q1.xy;
	gl_Position = vec4(p * u_scale * u_cssToClip, 0.0, 1.0);
}
`;

/** Full-screen triangle (spotlight dimming). */
export const SCREEN_VS = /* glsl */ `#version 300 es
precision highp float;
void main() {
	vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)) * 2.0 - 1.0;
	gl_Position = vec4(p, 0.0, 1.0);
}
`;

/** Solid premultiplied color. */
export const COLOR_FS = /* glsl */ `#version 300 es
precision mediump float;
uniform vec4 u_color;
out vec4 outColor;
void main() {
	outColor = u_color;
}
`;

/**
 * Pattern fill (DevLog-008-08): one pattern bit per CSS pixel, anchored to the
 * top-left of the view. Clear bits are discarded. Patterns live in an R8
 * array texture, one 32 x 32 layer per pattern; `u_patternSize` is the
 * pattern's own width and height, so any size up to 32 tiles exactly.
 * `u_patternOffset` shifts rows down per layer (KLayout's stipple offset).
 */
export const PATTERN_FS = /* glsl */ `#version 300 es
precision mediump float;
precision highp int;
precision mediump sampler2DArray;
uniform sampler2DArray u_patterns;
uniform int u_patternLayer;
uniform ivec2 u_patternSize;
uniform int u_patternOffset;
uniform float u_dpr;
uniform float u_viewHeight;
uniform vec4 u_color;
out vec4 outColor;
void main() {
	vec2 css = floor(vec2(gl_FragCoord.x, u_viewHeight - gl_FragCoord.y) / u_dpr);
	ivec2 p = ivec2(max(css, vec2(0.0)));
	int row = (p.y - u_patternOffset) % u_patternSize.y;
	ivec2 t = ivec2(p.x % u_patternSize.x, row < 0 ? row + u_patternSize.y : row);
	if (texelFetch(u_patterns, ivec3(t, u_patternLayer), 0).r < 0.5) discard;
	outColor = u_color;
}
`;

/**
 * Proxy frame: the 4 edges of a proxy quad as screen-space quads of constant
 * CSS width (24 vertices per proxy instance), same expansion as OUTLINE_VS.
 */
export const PROXY_FRAME_VS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
layout(location = 1) in vec4 i_q0;
layout(location = 2) in vec4 i_q1;
uniform float u_scale;
uniform vec2 u_cssToClip;
uniform float u_halfWidth;
vec2 corner(int k) {
	return k == 0 ? i_q0.xy : k == 1 ? i_q0.zw : k == 2 ? i_q1.xy : i_q1.zw;
}
void main() {
	int edge = gl_VertexID / 6;
	int c = gl_VertexID - edge * 6;
	vec2 s0 = corner(edge) * u_scale;
	vec2 s1 = corner((edge + 1) & 3) * u_scale;
	vec2 d = s1 - s0;
	float len = length(d);
	vec2 dir = len > 1e-6 ? d / len : vec2(1.0, 0.0);
	vec2 nrm = vec2(-dir.y, dir.x);
	float t = (c == 1 || c == 2 || c == 4) ? 1.0 : 0.0;
	float side = (c == 2 || c == 4 || c == 5) ? 1.0 : -1.0;
	vec2 css = mix(s0, s1, t) + dir * (t * 2.0 - 1.0) * u_halfWidth + nrm * side * u_halfWidth;
	gl_Position = vec4(css * u_cssToClip, 0.0, 1.0);
}
`;
