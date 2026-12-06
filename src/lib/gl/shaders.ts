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

/** Proxy boxes: eye-space DBU boxes, inflated to at least u_minHalf CSS px per side. */
export const PROXY_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 1) in vec4 i_box;
uniform float u_scale;
uniform vec2 u_cssToClip;
uniform float u_minHalf;
void main() {
	vec2 c = (i_box.xy + i_box.zw) * 0.5 * u_scale;
	vec2 h = max((i_box.zw - i_box.xy) * 0.5 * u_scale, vec2(u_minHalf));
	vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;
	gl_Position = vec4((c + corner * h) * u_cssToClip, 0.0, 1.0);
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
