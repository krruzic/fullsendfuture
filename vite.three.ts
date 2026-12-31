// three.js with shorter ways through what it does for every draw (docs/handoff/perf3-D.md): the same calls to the graphics
// card in the same order, but answers it worked out for the last frame are remembered instead of worked out again. Done
// to its text as it is bundled: the package stays as installed, and node (the tests, the tools) sees the original.
// Every edit must find its place exactly once: a new three.js version that moved something stops the build here.
//   attributes      uploaded already: seen from the attribute itself, no map
//   vertex arrays   found through four nested maps by id, then compared attribute by attribute: remembered on the object
//   programs        25 questions whether a material needs another one: asked again only when an answer can have changed
//   state           the same material twice in a row sets nothing twice
//   the camera      its matrices in one block for all programs
//   our own path    the places src/view/own.ts takes hold of it by
//   the scene walk  meshes are asked about first, bare nodes not at all
//   shapes          what is added to an object later has its place from the start: V8 knows an object by the order its
//                   members came in, and past four kinds at one place in the code each read is a search (perf4-cpu.md)
//   materials       what kind a material is and what three.js keeps about it, on one small card of the same shape for all
import type { Plugin } from "vite";

type Edit = [what: string, from: string, to: string];

const CORE: Edit[] = [
  [
    "a geometry's set of attributes has a number",
    `		this.attributes[ name ] = attribute;

		return this;`,
    `		this.attributes[ name ] = attribute;
		this.__shape = ( this.__shape | 0 ) + 1;

		return this;`,
  ],
  [
    "... that also changes when one goes",
    `		delete this.attributes[ name ];

		return this;`,
    `		delete this.attributes[ name ];
		this.__shape = ( this.__shape | 0 ) + 1;

		return this;`,
  ],
];

const MAIN: Edit[] = [
  // ── attributes ──
  [
    "attribute: is it there already",
    `		if ( attribute.isInterleavedBufferAttribute ) attribute = attribute.data;

		if ( attribute.isGLBufferAttribute ) {`,
    `		if ( attribute.isInterleavedBufferAttribute ) attribute = attribute.data;

		if ( attribute.__in === buffers && attribute.__sent === attribute.version ) return;

		if ( attribute.isGLBufferAttribute ) {`,
  ],
  [
    "attribute: now it is",
    `			updateBuffer( data.buffer, attribute, bufferType );

			data.version = attribute.version;

		}

	}`,
    `			updateBuffer( data.buffer, attribute, bufferType );

			data.version = attribute.version;

		}

		attribute.__in = buffers;
		attribute.__sent = attribute.version;

	}`,
  ],
  [
    "attribute: gone",
    `			gl.deleteBuffer( data.buffer );

			buffers.delete( attribute );`,
    `			gl.deleteBuffer( data.buffer );

			buffers.delete( attribute );
			attribute.__in = undefined;`,
  ],
  [
    "geometry: once a frame",
    `		if ( updateMap.get( buffergeometry ) !== frame ) {

			geometries.update( buffergeometry );

			updateMap.set( buffergeometry, frame );

		}`,
    `		if ( buffergeometry.__at !== frame || buffergeometry.__by !== updateMap ) {

			geometries.update( buffergeometry );

			buffergeometry.__at = frame;
			buffergeometry.__by = updateMap;

		}`,
  ],

  // ── vertex arrays ──
  [
    "vertex array: the object's own",
    `		const state = getBindingState( object, geometry, program, material );

		if ( currentState !== state ) {`,
    `		const last = object.__vao;
		let state;

		if ( last !== undefined && last.age === age && last.geometry === geometry && last.program === program && material.wireframe !== true ) {

			state = last.state;

		} else {

			state = getBindingState( object, geometry, program, material );
			if ( material.wireframe !== true ) object.__vao = { state, geometry, program, age };

		}

		if ( currentState !== state ) {`,
  ],
  [
    "vertex array: as it was set up",
    `		updateBuffers = needsUpdate( object, geometry, program, index );

		if ( updateBuffers ) saveCache( object, geometry, program, index );`,
    `		if ( state.shape === undefined || state.shape !== geometry.__shape || state.index !== index || object.isInstancedMesh === true ) {

			updateBuffers = needsUpdate( object, geometry, program, index );

			if ( updateBuffers ) saveCache( object, geometry, program, index );

			state.shape = geometry.__shape;

		}`,
  ],
  [
    "vertex array: who remembers one that is deleted",
    `	const defaultState = createBindingState( null );
	let currentState = defaultState;`,
    `	const defaultState = createBindingState( null );
	let currentState = defaultState;
	let age = {};`,
  ],
  [
    "vertex array: deleted",
    `	function deleteVertexArrayObject( vao ) {
`,
    `	function deleteVertexArrayObject( vao ) {

		age = {};
`,
  ],

  // ── uniforms ──
  [
    "uniforms: the three every draw sets",
    `	setValue( gl, name, value, textures ) {

		const u = this.map[ name ];`,
    `	place( gl, object ) {

		let own = this.own;

		if ( own === undefined ) own = this.own = [ this.map.modelViewMatrix, this.map.normalMatrix, this.map.modelMatrix ];

		if ( own[ 0 ] !== undefined ) own[ 0 ].setValue( gl, object.modelViewMatrix );
		if ( own[ 1 ] !== undefined ) own[ 1 ].setValue( gl, object.normalMatrix );
		if ( own[ 2 ] !== undefined ) own[ 2 ].setValue( gl, object.matrixWorld );

	}

	setValue( gl, name, value, textures ) {

		const u = this.map[ name ];`,
  ],
  [
    "uniforms: set by them",
    `			p_uniforms.setValue( _gl, 'modelViewMatrix', object.modelViewMatrix );
			p_uniforms.setValue( _gl, 'normalMatrix', object.normalMatrix );
			p_uniforms.setValue( _gl, 'modelMatrix', object.matrixWorld );`,
    `			p_uniforms.place( _gl, object );`,
  ],

  // ── programs ──
  [
    "program: is it the one it had",
    `			const envMap = environments.get( material.envMap || environment, usePMREM );
			const vertexAlphas`,
    `			const materialProperties = properties.get( material );
			const lights = currentRenderState.state.lights;
			const known = object.__program;
			const grids = currentRenderState.state.lightProbeGridArray.length;
			let needsProgramChange = false;

			if ( ! ( known !== undefined && _clippingEnabled === false &&
				known.properties === materialProperties &&
				known.program === materialProperties.currentProgram &&
				known.version === material.version && materialProperties.__version === material.version &&
				( materialProperties.needsLights !== true || materialProperties.lightsStateVersion === lights.state.version ) &&
				known.geometry === geometry && known.shape === geometry.__shape &&
				known.fog === fog && ( material.fog !== true || materialProperties.fog === fog ) &&
				known.envMap === material.envMap && known.environment === environment && known.used === materialProperties.envMap &&
				known.colorSpace === colorSpace && known.toneMapping === ( _currentRenderTarget === null ? _this.toneMapping : -1 ) &&
				known.grids === grids ) ) {

			const envMap = environments.get( material.envMap || environment, usePMREM );
			const vertexAlphas`,
  ],
  [
    "program: (declared above)",
    `			const morphTargetsCount = ( morphAttribute !== undefined ) ? morphAttribute.length : 0;

			const materialProperties = properties.get( material );
			const lights = currentRenderState.state.lights;

			if ( _clippingEnabled === true ) {`,
    `			const morphTargetsCount = ( morphAttribute !== undefined ) ? morphAttribute.length : 0;

			if ( _clippingEnabled === true ) {`,
  ],
  [
    "program: (declared above, too)",
    `			let needsProgramChange = false;

			if ( material.version === materialProperties.__version ) {`,
    `			if ( material.version === materialProperties.__version ) {`,
  ],
  [
    "program: remember it",
    `				needsProgramChange = true;
				materialProperties.__version = material.version;

			}

			//

			let program = materialProperties.currentProgram;`,
    `				needsProgramChange = true;
				materialProperties.__version = material.version;

			}

			const env = material.envMap || environment;

			if ( needsProgramChange === false && _currentRenderTarget?.isXRRenderTarget !== true &&
				object.isInstancedMesh !== true && object.isBatchedMesh !== true && object.isSkinnedMesh !== true &&
				( ! env || env.mapping === CubeUVReflectionMapping ) ) {

				object.__program = {
					properties: materialProperties, program: materialProperties.currentProgram, version: material.version,
					geometry, shape: geometry.__shape, fog,
					envMap: material.envMap, environment, used: materialProperties.envMap,
					colorSpace, toneMapping: _currentRenderTarget === null ? _this.toneMapping : -1, grids
				};

			}

			}

			//

			let program = materialProperties.currentProgram;`,
  ],

  // ── state ──
  [
    "state: the same material again",
    `			const program = setProgram( camera, scene, geometry, material, object );

			state.setMaterial( material, frontFaceCW );`,
    `			const again = material.id === _currentMaterialId && material.version === _setVersion && frontFaceCW === _setCW;

			const program = setProgram( camera, scene, geometry, material, object );

			if ( again === false ) {

				state.setMaterial( material, frontFaceCW );
				_setVersion = material.version;
				_setCW = frontFaceCW;

			}`,
  ],
  [
    "state: what was set last",
    `		let _currentMaterialId = -1;`,
    `		let _currentMaterialId = -1;
		let _setVersion = -1;
		let _setCW = false;`,
  ],

  // ── the scene walk ──
  [
    "walk: a scene that is written out as a list (src/view/flat.ts)",
    `		function projectObject( object, camera, groupOrder, sortObjects ) {

			if ( object.visible === false ) return;
`,
    `		let _alone = false;
		let _projected = null;
		const _touch = ( object ) => objects.update( object );
		const _push = ( object, geometry, material, groupOrder, z ) => currentRenderList.push( object, geometry, material, groupOrder, z, null, _projected );
		const _ask = ( object, groupOrder ) => {

			_alone = true;
			projectObject( object, _projected, groupOrder, _this.sortObjects );
			_alone = false;

		};

		function projectObject( object, camera, groupOrder, sortObjects ) {

			if ( object.visible === false ) return;

			if ( object.__flat !== undefined && sortObjects === true && object.__flat.fresh ) {

				_projected = camera;
				object.__flat.project( camera, _frustum, _projScreenMatrix, _touch, _push, _ask );
				return;

			}
`,
  ],
  [
    "walk: one node of such a list",
    `			const children = object.children;

			for ( let i = 0, l = children.length; i < l; i ++ ) {

				projectObject( children[ i ], camera, groupOrder, sortObjects );`,
    `			if ( _alone === true ) return;

			const children = object.children;

			for ( let i = 0, l = children.length; i < l; i ++ ) {

				projectObject( children[ i ], camera, groupOrder, sortObjects );`,
  ],
  [
    "walk: bare nodes",
    `			const visible = object.layers.test( camera.layers );

			if ( visible ) {

				if ( object.isGroup ) {`,
    `			const visible = object.type !== 'Object3D' && object.layers.test( camera.layers );

			if ( visible ) {

				if ( object.isMesh === true && Array.isArray( object.material ) === false ) {

					if ( ! object.frustumCulled || object.intersectsFrustum( _frustum ) ) {

						const geometry = objects.update( object );
						const material = object.material;

						if ( material.visible ) {

							if ( sortObjects ) {

								if ( object.boundingSphere !== undefined ) {

									if ( object.boundingSphere === null ) object.computeBoundingSphere();
									_vector4.copy( object.boundingSphere.center );

								} else {

									if ( geometry.boundingSphere === null ) geometry.computeBoundingSphere();
									_vector4.copy( geometry.boundingSphere.center );

								}

								_vector4
									.applyMatrix4( object.matrixWorld )
									.applyMatrix4( _projScreenMatrix );

							}

							currentRenderList.push( object, geometry, material, groupOrder, _vector4.z, null, camera );

						}

					}

				} else if ( object.isGroup ) {`,
  ],
];

/** Members the game and the edits below add to three.js's objects. */
const SHAPES: Edit[] = [
  [
    "shape: an object's",
    `		this.pivot = null;
`,
    `		this.pivot = null;

		this._listeners = undefined;
		this.onBeforeRender = this.onBeforeRender;
		this.onAfterRender = this.onAfterRender;
		this.seen = undefined;
		this.__vao = undefined;
		this.__program = undefined;
`,
  ],
  [
    "shape: a material's",
    `		this._alphaTest = 0;
`,
    `		this._alphaTest = 0;

		this._listeners = undefined;
		this.__card = undefined;
		this.__note = undefined;
		this.__by = undefined;
`,
  ],
  [
    "shape: a geometry's",
    `		this.drawRange = { start: 0, count: Infinity };
`,
    `		this.drawRange = { start: 0, count: Infinity };

		this._listeners = undefined;
		this.__shape = 0;
		this.__at = - 1;
		this.__by = undefined;
`,
  ],
];

const CARDS: Edit[] = [
  [
    "card: made",
    `		function setProgram( camera, scene, geometry, material, object ) {
`,
    `		// (its kind never changes; one renderer's properties are not another's)
		function cardOf( material ) {

			const standard = material.isMeshStandardMaterial === true;
			const lit = standard || material.isMeshLambertMaterial === true || material.isMeshPhongMaterial === true;
			const shader = material.isShaderMaterial === true;

			return material.__card = {
				of: properties, props: properties.get( material ), id: material.id, standard, lit, shader,
				ortho: lit || shader || material.isMeshToonMaterial === true || material.isMeshBasicMaterial === true,
				sprite: material.isSpriteMaterial === true
			};

		}

		function setProgram( camera, scene, geometry, material, object ) {
`,
  ],
  [
    "card: thrown away with what it holds",
    `			releaseMaterialProgramReferences( material );

			properties.remove( material );
`,
    `			releaseMaterialProgramReferences( material );

			properties.remove( material );
			material.__card = undefined;
`,
  ],
  [
    "card: read",
    `			const fog = scene.fog;
			const environment = ( material.isMeshStandardMaterial || material.isMeshLambertMaterial || material.isMeshPhongMaterial ) ? scene.environment : null;
			const colorSpace = ( _currentRenderTarget === null ) ? _this.outputColorSpace : ( _currentRenderTarget.isXRRenderTarget === true ? _currentRenderTarget.texture.colorSpace : ColorManagement.workingColorSpace );
			const usePMREM = material.isMeshStandardMaterial || ( material.isMeshLambertMaterial && ! material.envMap ) || ( material.isMeshPhongMaterial && ! material.envMap );
			const materialProperties = properties.get( material );`,
    `			let card = material.__card;
			if ( card === undefined || card.of !== properties ) card = cardOf( material );

			const fog = scene.fog;
			const environment = card.lit ? scene.environment : null;
			const colorSpace = ( _currentRenderTarget === null ) ? _this.outputColorSpace : ( _currentRenderTarget.isXRRenderTarget === true ? _currentRenderTarget.texture.colorSpace : ColorManagement.workingColorSpace );
			const materialProperties = card.props;`,
  ],
  [
    "card: the long way round",
    `				known.grids === grids ) ) {

			const envMap`,
    `				known.grids === grids ) ) {

			const usePMREM = card.standard || ( card.lit && ! material.envMap );
			const envMap`,
  ],
  [
    "card: whose turn it is",
    `			if ( material.id !== _currentMaterialId ) {

				_currentMaterialId = material.id;`,
    `			if ( card.id !== _currentMaterialId ) {

				_currentMaterialId = card.id;`,
  ],
  [
    "uniforms: the camera's, by their places",
    `				p_uniforms.setValue( _gl, 'projectionMatrix', camera.projectionMatrix );

				p_uniforms.setValue( _gl, 'viewMatrix', camera.matrixWorldInverse );

				const uCamPos = p_uniforms.map.cameraPosition;

				if ( uCamPos !== undefined ) {

					uCamPos.setValue( _gl, _vector3.setFromMatrixPosition( camera.matrixWorld ) );

				}
`,
    `				p_uniforms.look( _gl, camera, card.ortho );
`,
  ],
  [
    "uniforms: (set by them)",
    `				if ( material.isMeshPhongMaterial ||
					material.isMeshToonMaterial ||
					material.isMeshLambertMaterial ||
					material.isMeshBasicMaterial ||
					material.isMeshStandardMaterial ||
					material.isShaderMaterial ) {

					p_uniforms.setValue( _gl, 'isOrthographic', camera.isOrthographicCamera === true );

				}

`,
    ``,
  ],
  [
    "uniforms: their places",
    `	place( gl, object ) {

		let own = this.own;

		if ( own === undefined ) own = this.own = [ this.map.modelViewMatrix, this.map.normalMatrix, this.map.modelMatrix ];

		if ( own[ 0 ] !== undefined ) own[ 0 ].setValue( gl, object.modelViewMatrix );
		if ( own[ 1 ] !== undefined ) own[ 1 ].setValue( gl, object.normalMatrix );
		if ( own[ 2 ] !== undefined ) own[ 2 ].setValue( gl, object.matrixWorld );

	}
`,
    `	// (looked up by name once a program)
	named() {

		const m = this.map;

		return this.own = {
			modelView: m.modelViewMatrix, normal: m.normalMatrix, model: m.modelMatrix,
			projection: m.projectionMatrix, view: m.viewMatrix, eye: m.cameraPosition, ortho: m.isOrthographic,
			shaded: m.receiveShadow, exposure: m.toneMappingExposure
		};

	}

	place( gl, object ) {

		const own = this.own === undefined ? this.named() : this.own;

		if ( own.modelView !== undefined ) own.modelView.setValue( gl, object.modelViewMatrix );
		if ( own.normal !== undefined ) own.normal.setValue( gl, object.normalMatrix.getNormalMatrix( object.modelViewMatrix ) );
		if ( own.model !== undefined ) own.model.setValue( gl, object.matrixWorld );

	}

	look( gl, camera, ortho ) {

		const own = this.own === undefined ? this.named() : this.own;

		if ( own.projection !== undefined ) own.projection.setValue( gl, camera.projectionMatrix );
		if ( own.view !== undefined ) own.view.setValue( gl, camera.matrixWorldInverse );
		if ( own.eye !== undefined ) own.eye.setValue( gl, _eye.setFromMatrixPosition( camera.matrixWorld ) );
		if ( own.ortho !== undefined && ortho === true ) own.ortho.setValue( gl, camera.isOrthographicCamera === true );

	}
`,
  ],
  [
    "uniforms: a place to work an eye out",
    `// Root Container

class WebGLUniforms {`,
    `// Root Container

const _eye = /*@__PURE__*/ new Vector3();

class WebGLUniforms {`,
  ],
  [
    "uniforms: shadows on it",
    `				p_uniforms.setValue( _gl, 'receiveShadow', object.receiveShadow );`,
    `				if ( p_uniforms.own.shaded !== undefined ) p_uniforms.own.shaded.setValue( _gl, object.receiveShadow );`,
  ],
  [
    "uniforms: exposure",
    `				p_uniforms.setValue( _gl, 'toneMappingExposure', _this.toneMappingExposure );`,
    `				if ( p_uniforms.own.exposure !== undefined ) p_uniforms.own.exposure.setValue( _gl, _this.toneMappingExposure );`,
  ],
  [
    "card: the light round it",
    `			if ( ( material.isMeshStandardMaterial || material.isMeshLambertMaterial || material.isMeshPhongMaterial ) && material.envMap === null && scene.environment !== null ) {`,
    `			if ( card.lit && material.envMap === null && scene.environment !== null ) {`,
  ],
  [
    "card: a shader's own numbers",
    `			if ( material.isShaderMaterial && material.uniformsNeedUpdate === true ) {`,
    `			if ( card.shader && material.uniformsNeedUpdate === true ) {`,
  ],
  ["card: a sprite", `			if ( material.isSpriteMaterial ) {`, `			if ( card.sprite ) {`],
  [
    "a normal matrix: worked out where a shader wants one (place)",
    `			object.normalMatrix.getNormalMatrix( object.modelViewMatrix );

			material.onBeforeRender(`,
    `
			material.onBeforeRender(`,
  ],
  [
    "one material for all: asked for only where there is one",
    `				if ( material.allowOverride === true && overrideMaterial !== null ) {`,
    `				if ( overrideMaterial !== null && material.allowOverride === true ) {`,
  ],
  // (NaN is no number a uniform had; a list that grew from nothing holds its numbers one by one, each in a box)
  [
    "uniforms: what was sent, in a row of numbers",
    `		this.cache = [];
		this.type = activeInfo.type;
		this.setValue = getSingularSetter( activeInfo.type );`,
    `		const _n = { 0x1406: 1, 0x8b50: 2, 0x8b51: 3, 0x8b52: 4, 0x8b5b: 9, 0x8b5c: 16 }[ activeInfo.type ];
		this.cache = _n === undefined ? [] : new Float64Array( _n ).fill( NaN );
		this.type = activeInfo.type;
		this.setValue = getSingularSetter( activeInfo.type );`,
  ],
  [
    "attribute: its buffer, from itself",
    `	function get( attribute ) {

		if ( attribute.isInterleavedBufferAttribute ) attribute = attribute.data;

		return buffers.get( attribute );`,
    `	function get( attribute ) {

		if ( attribute.isInterleavedBufferAttribute ) attribute = attribute.data;
		if ( attribute.__in === buffers && attribute.__data !== undefined ) return attribute.__data;

		return attribute.__in === buffers ? ( attribute.__data = buffers.get( attribute ) ) : buffers.get( attribute );`,
  ],
  // (the menus' renderer and the battle's share the cars' geometries: each has a buffer of its own)
  [
    "attribute: another renderer's buffer is not this one's",
    `		attribute.__in = buffers;
`,
    `		if ( attribute.__in !== buffers ) attribute.__data = undefined;
		attribute.__in = buffers;
`,
  ],
  [
    "attribute: gone, that too",
    `			attribute.__in = undefined;`,
    `			attribute.__in = undefined;
			attribute.__data = undefined;`,
  ],
];

/**
 * The camera of a render() in one block that all shaders read, written once a render, not into every program in every view
 * (three and more calls each, fifty programs, four views). A ring of small buffers: none is written while the graphics
 * card may still be reading it. A shader with a projection of its own in it (transmission) keeps three.js's way.
 */
const CAMERA: Edit[] = [
  [
    "camera: in the vertex shader",
    `			'uniform mat4 projectionMatrix;',
			'uniform mat4 viewMatrix;',
			'uniform mat3 normalMatrix;',
			'uniform vec3 cameraPosition;',`,
    `			parameters.transmission ? 'uniform mat4 projectionMatrix;\\nuniform mat4 viewMatrix;\\nuniform vec3 cameraPosition;' : CAMERA_BLOCK,
			'uniform mat3 normalMatrix;',`,
  ],
  [
    "camera: in the fragment shader",
    `			'uniform mat4 viewMatrix;',
			'uniform vec3 cameraPosition;',
			'uniform bool isOrthographic;',

			( parameters.toneMapping`,
    `			parameters.transmission ? 'uniform mat4 viewMatrix;\\nuniform vec3 cameraPosition;' : CAMERA_BLOCK,
			'uniform bool isOrthographic;',

			( parameters.toneMapping`,
  ],
  [
    "camera: the block",
    `// Root Container

const _eye`,
    `// Root Container

const CAMERA_BLOCK = 'layout(std140) uniform CameraBlock { highp mat4 projectionMatrix; highp mat4 viewMatrix; highp vec3 cameraPosition; };';
// (past those three.js gives out itself)
const CAMERA_POINT = 11;

const _eye`,
  ],
  [
    "camera: its numbers are no uniforms of a program",
    `				addr = gl.getUniformLocation( program, info.name );

			parseUniform( info, addr, this );`,
    `				addr = gl.getUniformLocation( program, info.name );

			if ( addr === null ) continue;

			parseUniform( info, addr, this );`,
  ],
  [
    "camera: which programs read it",
    `			shaded: m.receiveShadow, exposure: m.toneMappingExposure
		};`,
    `			shaded: m.receiveShadow, exposure: m.toneMappingExposure,
			block: this.block
		};`,
  ],
  [
    "camera: tied to its place",
    `		this.seq = [];
		this.map = {};

		const n = gl.getProgramParameter( program, gl.ACTIVE_UNIFORMS );`,
    `		this.seq = [];
		this.map = {};

		const at = gl.getUniformBlockIndex( program, 'CameraBlock' );

		this.block = at !== gl.INVALID_INDEX;
		if ( this.block ) gl.uniformBlockBinding( program, at, CAMERA_POINT );

		const n = gl.getProgramParameter( program, gl.ACTIVE_UNIFORMS );`,
  ],
  [
    "camera: written",
    `		// (its kind never changes; one renderer's properties are not another's)`,
    `		const _block = new Float32Array( 36 );
		const _blocks = [];
		let _blockAt = - 1;
		let _blockOf = null;

		function sendCamera( camera ) {

			_blockOf = camera;

			const p = camera.projectionMatrix.elements, v = camera.matrixWorldInverse.elements, w = camera.matrixWorld.elements;
			let same = _blockAt >= 0;

			for ( let i = 0; i < 16; i ++ ) {

				const a = Math.fround( p[ i ] ), b = Math.fround( v[ i ] );
				if ( _block[ i ] !== a || _block[ 16 + i ] !== b ) ( ( same = false ), ( _block[ i ] = a ), ( _block[ 16 + i ] = b ) );

			}

			for ( let i = 0; i < 3; i ++ ) {

				const a = Math.fround( w[ 12 + i ] );
				if ( _block[ 32 + i ] !== a ) ( ( same = false ), ( _block[ 32 + i ] = a ) );

			}

			if ( same ) return;

			_blockAt = ( _blockAt + 1 ) % 128;

			let buffer = _blocks[ _blockAt ];

			if ( buffer === undefined ) {

				buffer = _blocks[ _blockAt ] = _gl.createBuffer();
				_gl.bindBufferBase( _gl.UNIFORM_BUFFER, CAMERA_POINT, buffer );
				_gl.bufferData( _gl.UNIFORM_BUFFER, _block, _gl.DYNAMIC_DRAW );
				return;

			}

			_gl.bindBufferBase( _gl.UNIFORM_BUFFER, CAMERA_POINT, buffer );
			_gl.bufferSubData( _gl.UNIFORM_BUFFER, 0, _block );

		}

		// (its kind never changes; one renderer's properties are not another's)`,
  ],
  [
    "camera: before the first program that reads it",
    `				p_uniforms.look( _gl, camera, card.ortho );`,
    `				p_uniforms.look( _gl, camera, card.ortho );
				if ( p_uniforms.own.block === true && _blockOf !== camera ) sendCamera( camera );`,
  ],
  [
    "camera: another render, another look",
    `			_currentCamera = null;
`,
    `			_currentCamera = null;
			_blockOf = null;
`,
  ],
  [
    "camera: a context that came back has none of them",
    `			_isContextLost = false;
`,
    `			_isContextLost = false;
			_blocks.length = 0;
			_blockAt = - 1;
`,
  ],
];

/**
 * What our own path through the scene's draws (src/view/own.ts) needs of three.js: a place in renderScene() to stand in for
 * its loop, its vertex arrays, state and uniforms by the caches it keeps itself, so either may draw after the other; and
 * which vertex data has changed, told by the data instead of asked of every geometry in every view.
 */
const OWN_CORE: Edit[] = [
  [
    "own: vertex data tells when it changes",
    `class BufferAttribute extends EventDispatcher {
`,
    `const _marked = { on: false, list: [] };
const _mark = ( a ) => {

	if ( _marked.on === true && a.__marked !== true && a.__in !== undefined ) {

		a.__marked = true;
		_marked.list.push( a );

	}

};

class BufferAttribute extends EventDispatcher {

	static get marked() {

		return _marked;

	}
`,
  ],
  [
    "own: ... an attribute",
    `	set needsUpdate( value ) {

		if ( value === true ) this.version ++;

	}

	/**
	 * Sets the usage of this buffer attribute.`,
    `	set needsUpdate( value ) {

		if ( value === true ) {

			this.version ++;
			_mark( this );

		}

	}

	/**
	 * Sets the usage of this buffer attribute.`,
  ],
  [
    "own: ... several in one",
    `	set needsUpdate( value ) {

		if ( value === true ) this.version ++;

	}

	/**
	 * Sets the usage of this interleaved buffer.`,
    `	set needsUpdate( value ) {

		if ( value === true ) {

			this.version ++;
			_mark( this );

		}

	}

	/**
	 * Sets the usage of this interleaved buffer.`,
  ],
  [
    "own: places on an object",
    `		this.__program = undefined;
`,
    `		this.__program = undefined;
		this.__own = undefined;
		this.__cull = undefined;
`,
  ],
  [
    "own: ... on a material",
    `		this.__note = undefined;
`,
    `		this.__note = undefined;
		this.__own = undefined;
`,
  ],
];

const OWN: Edit[] = [
  [
    "own: which kind of buffer it is",
    `		attribute.__in = buffers;
`,
    `		attribute.__in = buffers;
		attribute.__type = bufferType;
`,
  ],
  [
    "own: vertex arrays",
    `	return {

		setup: setup,
		reset: reset,
		resetDefaultState: resetDefaultState,`,
    `	// one that reads its triangles from \`elements\`, kept by who asked for it
	function make( object, material, program, geometry, elements ) {

		const made = createBindingState( createVertexArrayObject() );
		bind( made );
		setupVertexAttributes( object, material, program, geometry );
		gl.bindBuffer( gl.ELEMENT_ARRAY_BUFFER, elements );

		return made;

	}

	function bind( state ) {

		if ( currentState === state ) return;

		currentState = state;
		bindVertexArrayObject( state.object );

	}

	function bare() {

		bind( defaultState );

	}

	return {

		make, bind, bare,
		drop: ( state ) => {

			if ( currentState === state ) bare();
			gl.deleteVertexArray( state.object );

		},
		age: () => age,
		setup: setup,
		reset: reset,
		resetDefaultState: resetDefaultState,`,
  ],
  [
    "own: the way in",
    `			info.programs = programCache.programs;
`,
    `			info.programs = programCache.programs;

			_this.__inside = {
				state, textures, attributes, bindingStates, properties, objects, info,
				camera: sendCamera, draw: renderObject, environment: environments.get,
				lights: () => currentRenderState.state.lights.state,
				forget: () => {

					_currentMaterialId = - 1;
					_currentCamera = null;

				},
				refresh: ( material, props, scene, camera ) => {

					const u = props.uniforms, fog = scene.fog;

					if ( material.__card !== undefined && material.__card.lit && material.envMap === null && scene.environment !== null ) u.envMapIntensity.value = scene.environmentIntensity;
					if ( u.dfgLUT !== undefined ) u.dfgLUT.value = getDFGLUT();
					if ( fog && material.fog === true ) materials.refreshFogUniforms( u, fog );
					materials.refreshMaterialUniforms( u, material, _pixelRatio, _height, currentRenderState.state.transmissionRenderTarget[ camera.id ] );

				}
			};
`,
  ],
  [
    "own: instead of its loop",
    `			if ( opaqueObjects.length > 0 ) renderObjects( opaqueObjects, scene, camera );
			if ( transmissiveObjects.length > 0 ) renderObjects( transmissiveObjects, scene, camera );
			if ( transparentObjects.length > 0 ) renderObjects( transparentObjects, scene, camera );

			// Ensure`,
    `			if ( scene.__flat !== undefined && scene.__flat.drawer !== null ) {

				scene.__flat.drawer.run( opaqueObjects, transparentObjects, scene, camera );

			} else {

			if ( opaqueObjects.length > 0 ) renderObjects( opaqueObjects, scene, camera );
			if ( transmissiveObjects.length > 0 ) renderObjects( transmissiveObjects, scene, camera );
			if ( transparentObjects.length > 0 ) renderObjects( transparentObjects, scene, camera );

			}

			// Ensure`,
  ],
  [
    "own: three.js has drawn with this program",
    `			p_uniforms.place( _gl, object );`,
    `			p_uniforms.place( _gl, object );
			p_uniforms.others ++;`,
  ],
  [
    "own: (how often)",
    `		this.block = at !== gl.INVALID_INDEX;
`,
    `		this.block = at !== gl.INVALID_INDEX;
		this.others = 0;
`,
  ],
];

export function leaner(code: string, edits: Edit[]): string {
  for (const [what, from, to] of edits) {
    const at = code.indexOf(from);
    if (at < 0 || code.indexOf(from, at + 1) >= 0)
      throw new Error(`vite.three.ts: three.js has changed under "${what}": look at that edit again`);
    code = code.slice(0, at) + to + code.slice(at + from.length);
  }
  return code;
}

const transform = (code: string, id: string): { code: string; map: null } | null => {
  const file = id.replace(/\\/g, "/").split("?")[0];
  if (file.endsWith("/three/build/three.module.js"))
    return { code: [MAIN, CARDS, CAMERA, OWN].reduce(leaner, code), map: null };
  if (file.endsWith("/three/build/three.core.js"))
    return { code: [CORE, SHAPES, OWN_CORE].reduce(leaner, code), map: null };
  return null;
};

/** For the build, and for the dev server's own bundling of packages. */
export function leanThree(): Plugin {
  // (its cache is renewed when a plugin's name changes)
  let h = 0;
  for (const c of JSON.stringify([CORE, SHAPES, OWN_CORE, MAIN, CARDS, CAMERA, OWN]))
    h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0;
  return {
    name: "rush-lean-three",
    enforce: "pre",
    transform,
    config: () => ({
      optimizeDeps: { rolldownOptions: { plugins: [{ name: `rush-lean-three-${h >>> 0}`, transform }] } },
    }),
  };
}
