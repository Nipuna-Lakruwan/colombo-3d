import * as THREE from 'three';

/** Uniforms every material reads, so one update changes the whole scene. */
export const U = {
  uTime: { value: 0 },
  uNight: { value: 0 },          // 0 by day, 1 when lights are on
  uLate: { value: 0 },           // 0 in the evening, 1 in the small hours, when fewer windows are lit
  uRise: { value: 1 },           // opening animation
  uSource: { value: 0 },         // 1 colours buildings by where their height came from
  uHaze: { value: new THREE.Color() },
  uHazeSun: { value: new THREE.Color() },
  uZenith: { value: new THREE.Color() },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunColor: { value: new THREE.Color() },
  uFogFar: { value: 9000 },
  uBox: { value: new THREE.Vector4() }, // x0, z0, x1, z1 of the mapped area
};

/** Haze by distance, plus a fade at the border of the mapped area so it ends softly. */
export const HAZE_GLSL = /* glsl */ `
uniform vec3 uHaze; uniform vec3 uHazeSun; uniform vec3 uSunDir; uniform float uFogFar; uniform vec4 uBox;
vec3 hazeColor(vec3 dir) {
  float toSun = max(dot(normalize(vec3(dir.x, 0., dir.z)), normalize(vec3(uSunDir.x, 0.0001, uSunDir.z))), 0.);
  return mix(uHaze, uHazeSun, pow(toSun, 5.));
}
vec3 applyHaze(vec3 c, vec3 w, bool edge) {
  vec3 d = w - cameraPosition; float dist = length(d);
  float f = 1. - exp(-pow(dist / uFogFar, 1.6) * 2.6);
  if (edge) {
    float m = min(min(uBox.z - w.x, w.z - uBox.y), uBox.w - w.z);
    f = max(f, 1. - smoothstep(0., 420., m));
  }
  return mix(c, hazeColor(d / dist), clamp(f, 0., 1.));
}`;

/** Adds the shared haze to a built-in material, in linear light before tone mapping. */
export function hazePatch(shader: THREE.WebGLProgramParametersWithUniforms): void {
  Object.assign(shader.uniforms, U);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vW;')
    .replace('#include <project_vertex>', '#include <project_vertex>\nvW = (modelMatrix * vec4(transformed, 1.)).xyz;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\nvarying vec3 vW;\n${HAZE_GLSL}`)
    .replace('#include <opaque_fragment>', `#include <opaque_fragment>\ngl_FragColor.rgb = applyHaze(gl_FragColor.rgb, vW, true);`);
}
