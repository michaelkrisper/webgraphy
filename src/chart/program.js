import { logger } from "../utils/logger.js";

/**
 * A program, the state of its attributes and its uniforms by name.
 * @typedef {object} Program
 * @property {WebGLProgram} program
 * @property {WebGLVertexArrayObject} attributes
 * @property {Record<string, WebGLUniformLocation | null>} u
 */

/**
 * @param {WebGL2RenderingContext} gl
 * @param {readonly string[]} shaders source of the vertex and the fragment shader
 * @returns {Program | null} null if the driver does not take it
 */
export function createProgram(gl, shaders) {
	const program = gl.createProgram();
	shaders.forEach((source, i) => {
		const shader = /** @type {WebGLShader} */ (
			gl.createShader(i === 0 ? gl.VERTEX_SHADER : gl.FRAGMENT_SHADER)
		);
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
			logger.error("Shader error:", gl.getShaderInfoLog(shader));
		gl.attachShader(program, shader);
	});
	gl.linkProgram(program);
	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
		logger.error("Program error:", gl.getProgramInfoLog(program));
		return null;
	}
	/** @type {Program["u"]} */
	const u = {};
	const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
	for (let i = 0; i < count; i++) {
		const { name } = /** @type {WebGLActiveInfo} */ (
			gl.getActiveUniform(program, i)
		);
		u[name] = gl.getUniformLocation(program, name);
	}
	return { program, attributes: gl.createVertexArray(), u };
}
