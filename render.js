import { glass } from './glass.js'

// Only the roof and the two camera-facing walls of a column are visible.
export const vertex = `#version 300 es
precision highp float;
precision highp int;
layout(location=0) in vec4 cell;
layout(location=1) in vec4 material;
layout(location=2) in vec4 neighbors;
layout(location=3) in vec2 corner;
uniform vec4 view;
uniform vec2 size;
out vec3 local;
flat out vec4 paint;
flat out vec4 gaps;
flat out int face;
flat out float glint;

void main() {
  face = gl_VertexID / 6;
  bool tool = material.w < 0.;
  bool terrain = !tool && cell.w == 0.;
  vec2 uv = face == 0 ? corner : face == 1 ? vec2(1., corner.x) : vec2(corner.x, 1.);
  vec2 ij = tool ? mix(cell.xy, neighbors.xy, uv) : cell.xy + (uv - .5) * material.w;
  float altitude = cell.z;
  if (face != 0 && corner.y == 1.) {
    // Collapse hidden walls and reuse the adjacent roof's exact height.
    if (terrain) altitude = min(cell.z, face == 1 ? neighbors.z : neighbors.w);
    else altitude -= tool && face == 2 ? abs(neighbors.z) : cell.w;
  }
  local = vec3(uv, altitude - cell.z);
  float x = view.x * (ij.x - ij.y);
  float y = view.w + view.y * (ij.x + ij.y) - view.z * altitude;
  gl_Position = vec4(x * 2. / size.x, 1. - y * 2. / size.y,
                     -(ij.x + ij.y + altitude * 0.91) / 512., 1.);
  gaps = terrain ? neighbors - cell.z : neighbors;
  paint = material;
  glint = 0.;
  if (tool) {
    if (neighbors.z < 0. && face != 0) face = 3 - face;
    return;
  }
  // A highlight breaks across adjacent blocks as the local slope changes.
  vec2 slope = gaps.xy - gaps.zw;
  vec2 streak = vec2(0.38 * cos(cell.x * .18 + cell.y * .07), .5 * sin(cell.y * .22)) + vec2(-.3,.35);
  vec2 delta = slope * .58 - streak;
  glint = exp(-dot(delta,delta) * 12.);
}`

export const fragment = `#version 300 es
precision highp float;
precision highp int;
in vec3 local;
flat in vec4 paint;
flat in vec4 gaps;
flat in int face;
flat in float glint;
out vec4 color;

void main() {
  vec3 tint = paint.rgb;
  if (paint.w < 0.) {
    float exposure = face == 0 ? 1.04 : face == 1 ? .60 : .98;
    float bevel = face == 0 ? .012 : (1. - smoothstep(.0,.12,-local.z / max(.01,-paint.w))) * .082;
    color = vec4(tint * (exposure + gaps.w * .32) + vec3(1.,.9,.8) * bevel, 1.);
    return;
  }
  vec4 edge = max(vec4(0.), vec4(local.xy, 1. - local.xy));
  bool dirt = paint.w > .99;
  vec3 pixel = fwidth(local);
  if (face == 0) {
    // Narrow bevels on exposed edges and soft occlusion by higher neighbours.
    vec4 raised = smoothstep(vec4(.0), vec4(.8), gaps);
    vec4 shadow = raised * exp(-3.6 * edge);
    float ao = dot(shadow, vec4(.42,.26,.24,.34));
    // Filter the rim and glints over at least a pixel as a cell moves.
    float width = max(.085, pixel.x);
    float rim = dot((1. - smoothstep(vec4(0.), vec4(width),edge)) *
                    (.15 + .85 * smoothstep(vec4(.03),vec4(.37),-gaps)), vec4(.28,.14,.04,.06)) * (.085 / width);
    float band = max(.05, fwidth(local.x + local.y));
    float reflection = smoothstep(.65,.96,glint) * (1. - smoothstep(.07 - band, .07 + band,
                         abs(local.x + local.y - .56))) * smoothstep(.1,.22,local.y);
    float sheen = dirt ? glint * .14 + reflection * .58 : .08;
    tint = tint * (1.03 - .085 * local.x - min(ao, .63))
         + vec3(1.,.83,.59) * (rim + sheen) * (1. - min(ao,.9));
  } else {
    float drop = face == 1 ? -gaps.z : -gaps.w;
    vec3 roof = tint;
    float light = face == 1 ? .49 : .77;
    float contact = dirt ? .24 * exp(-4. * max(0., drop + local.z)) : 0.;
    // A multisampled pixel center can fall just outside the visible wall.
    tint *= light - contact + (dirt ? .06 : .14) * exp(4. * min(local.z, 0.));
    tint += vec3(.10,.057,.026) * (1. - smoothstep(.0,max(.055,pixel.z),-local.z));
    if (dirt) tint = mix(roof, tint, smoothstep(.0, max(.04, 1.5 * pixel.z), drop));
  }
  color = vec4(tint, 1.);
}`

function compile(gl, vs, fs) {
  const program = gl.createProgram()
  for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader))
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program))
  return program
}

export function renderer(gl, mud) {
  const program = compile(gl, vertex, fragment)
  gl.useProgram(program)
  // Keep a non-instanced attribute for WebGL drivers that require one.
  const vertices = gl.createBuffer()
  const quad = [0,0, 1,0, 1,1, 0,0, 1,1, 0,1]
  gl.bindBuffer(gl.ARRAY_BUFFER, vertices)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([...quad, ...quad, ...quad]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(3)
  gl.vertexAttribPointer(3, 2, gl.FLOAT, false, 0, 0)
  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, mud.data.byteLength, gl.DYNAMIC_DRAW)
  for (let a = 0; a < 3; ++a) {
    gl.enableVertexAttribArray(a)
    gl.vertexAttribPointer(a, 4, gl.FLOAT, false, 48, a * 16)
    gl.vertexAttribDivisor(a, 1)
  }
  gl.uniform4f(gl.getUniformLocation(program, 'view'), mud.dx, mud.dy, mud.rise, mud.center)
  gl.uniform2f(gl.getUniformLocation(program, 'size'), mud.width, mud.height)
  gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight)
  gl.enable(gl.DEPTH_TEST)
  gl.clearColor(.24, .11, .07, 1)
  const stand = mud.plots.find(plot => plot.id === 'prism')
  const crystal = stand && glass(gl, mud, stand, compile)
  return {
    draw() {
      const count = mud.pack()
      gl.useProgram(program)
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, mud.data, 0, count * 12)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 18, count)
      crystal?.draw()
    },
    dispose() {
      crystal?.dispose()
      gl.deleteBuffer(vertices)
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
    }
  }
}
