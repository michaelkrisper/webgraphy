/*
 * The three programs of the renderer, as pairs of vertex and fragment shader.
 * Attributes have fixed locations, which the renderer binds by number.
 */

/**
 * From data to device pixels. `scale` holds factor and offset of x, then of y;
 * `log_ref` whether x and y are logarithmic, then the reference of each column.
 *
 * On a log axis the value itself is put together in float32 first. The offset
 * from a reference, which keeps linear axes precise, is not needed there: a
 * log axis shows relative differences, and seven digits are far finer than a
 * pixel. A value that is not positive has no place and reports false.
 */
const PLACE = `
      uniform vec4 scale;
      uniform vec4 log_ref;

      bool onAxis(float v, float is_log, float ref, out float u) {
        float a = ref + v;
        u = is_log > 0.5 ? log(max(a, 1e-38)) * 0.43429448190325176 : v;
        return is_log < 0.5 || a > 0.0;
      }

      bool place(float x, float y, out vec2 p) {
        bool ok_x = onAxis(x, log_ref.x, log_ref.z, p.x);
        bool ok_y = onAxis(y, log_ref.y, log_ref.w, p.y);
        p = p * scale.xz + scale.yw;
        return ok_x && ok_y;
      }
`;

/** From device pixels, counted from the top left, to clip space. */
const TO_CLIP = `
      uniform vec2 resolution;
      vec4 toClip(vec2 p) {
        return vec4(p.x / resolution.x * 2.0 - 1.0, 1.0 - p.y / resolution.y * 2.0, 0.0, 1.0);
      }
`;

/** Outside the view, so that nothing is drawn. */
const NOWHERE = "vec4(2.0, 2.0, 2.0, 1.0)";

/** Markers, and the lines and triangles of the axes. */
export const SHAPE_SHADERS = [
	`#version 300 es
      layout(location = 0) in float x;
      layout(location = 1) in float y;
      uniform float size;
${PLACE}${TO_CLIP}
      void main() {
        vec2 p;
        gl_Position = place(x, y, p) ? toClip(p) : ${NOWHERE};
        gl_PointSize = size;
      }
`,
	`#version 300 es
      precision highp float;
      uniform vec4 color;
      uniform int form; // 0 circle, 1 square, 2 cross, 3 filled
      uniform highp float size;
      out vec4 fragColor;

      void main() {
        float alpha = color.a;
        vec2 p = gl_PointCoord - 0.5;
        if (form < 2) {
          vec2 px = p * size;
          float d = form == 0 ? length(px) : max(abs(px.x), abs(px.y));
          alpha *= 1.0 - smoothstep(-0.5, 0.5, d - 0.5 * size);
        } else if (form == 2) {
          // At least 1.5 px wide, however small the marker.
          float t = max(0.15, 1.5 / size);
          if (abs(p.x - p.y) > t && abs(p.x + p.y) > t) discard;
        }
        if (alpha <= 0.0) discard;
        fragColor = vec4(color.rgb * alpha, alpha);
      }
`,
];

/**
 * Series lines. Each instance is one segment, widened to a rectangle around it
 * with room for round ends and a soft edge. The ends of consecutive segments
 * lie on each other and make round joins.
 */
export const LINE_SHADERS = [
	`#version 300 es
      layout(location = 0) in float x0;
      layout(location = 1) in float y0;
      layout(location = 2) in float x1;
      layout(location = 3) in float y1;
      layout(location = 4) in float along;
      uniform float width;
      out vec2 v_pos;
      flat out vec2 v_p0;
      flat out vec2 v_p1;
      flat out float v_along;
${PLACE}${TO_CLIP}
      void main() {
        v_along = along;
        // Without a place for either end the line breaks, as at a gap.
        bool ok0 = place(x0, y0, v_p0);
        bool ok1 = place(x1, y1, v_p1);
        if (!ok0 || !ok1) {
          gl_Position = ${NOWHERE};
          return;
        }
        vec2 seg = v_p1 - v_p0;
        float len = length(seg);
        // Two samples in one place still make a dot.
        vec2 dir = len > 1e-4 ? seg / len : vec2(1.0, 0.0);
        float reach = width * 0.5 + 1.0;
        // The corners of two triangles: start or end, left or right.
        int i = gl_VertexID;
        bool at_end = i == 2 || i == 3 || i == 5;
        float side = i == 1 || i == 4 || i == 5 ? reach : -reach;
        v_pos = (at_end ? v_p1 + dir * reach : v_p0 - dir * reach) + vec2(-dir.y, dir.x) * side;
        gl_Position = toClip(v_pos);
      }
`,
	`#version 300 es
      precision highp float;
      in vec2 v_pos;
      flat in vec2 v_p0;
      flat in vec2 v_p1;
      flat in float v_along;
      uniform vec4 color;
      uniform float width;
      uniform vec2 dash; // length of dash and gap in device px; 0 for solid
      out vec4 fragColor;

      void main() {
        vec2 seg = v_p1 - v_p0;
        float len2 = dot(seg, seg);
        float h = len2 > 0.0 ? clamp(dot(v_pos - v_p0, seg) / len2, 0.0, 1.0) : 0.0;
        float d = distance(v_pos, v_p0 + seg * h);
        float half_width = max(width * 0.5, 0.5);
        float alpha = 1.0 - smoothstep(half_width - 0.5, half_width + 0.5, d);
        if (dash.x > 0.0) {
          float m = mod(v_along + h * sqrt(len2), dash.x + dash.y);
          alpha *= 1.0 - smoothstep(dash.x - 0.5, dash.x + 0.5, m);
        }
        if (alpha <= 0.003) discard;
        fragColor = vec4(color.rgb * alpha, alpha);
      }
`,
];

/** Text. Each instance shows one part of the atlas texture. */
export const LABEL_SHADERS = [
	`#version 300 es
      layout(location = 0) in vec2 anchor;
      layout(location = 1) in vec2 offset; // of the top left corner, before the turn
      layout(location = 2) in vec4 region; // in the atlas: x, y, width, height in px
      layout(location = 3) in float turn; // by -1, 0 or 1 quarter around the anchor
      uniform sampler2D atlas;
      out vec2 v_uv;
${TO_CLIP}
      void main() {
        int i = gl_VertexID;
        vec2 corner = vec2(i == 2 || i == 3 || i == 5, i == 1 || i == 4 || i == 5) * region.zw;
        vec2 p = offset + corner;
        if (turn != 0.0) p = vec2(-p.y, p.x) * turn;
        v_uv = (region.xy + corner) / vec2(textureSize(atlas, 0));
        gl_Position = toClip(anchor + p);
      }
`,
	`#version 300 es
      precision mediump float;
      in vec2 v_uv;
      uniform sampler2D atlas;
      out vec4 fragColor;

      void main() {
        fragColor = texture(atlas, v_uv);
      }
`,
];
