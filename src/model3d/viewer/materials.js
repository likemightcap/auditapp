import * as T from 'three'

// Small procedural finishes. They need no image files, so the model opens as fast offline as online and the
// downloaded viewer stays self-contained. Detail fades out before it is finer than a pixel.
const finish = {
  Shingle: { kind: 1, roughness: 0.94 },
  Chalk: { kind: 2, roughness: 0.86 },
  Floor: { kind: 3, roughness: 0.62 },
  Oak: { kind: 3, roughness: 0.58 },
  Lumber: { kind: 4, roughness: 0.82 },
  Sheathing: { kind: 4, roughness: 0.9 },
  Concrete: { kind: 5, roughness: 0.96 },
  Footing: { kind: 5, roughness: 0.96 },
  Stone: { kind: 5, roughness: 0.95 },
  Garage: { kind: 5, roughness: 0.92 },
  Batt: { kind: 6, roughness: 1 },
  Blown: { kind: 6, roughness: 1 },
  Cellulose: { kind: 6, roughness: 1 },
  SprayFoam: { kind: 6, roughness: 0.95 },
  MineralWool: { kind: 6, roughness: 1 },
  Glass: { kind: 7, roughness: 0.2 },
  Rooflight: { kind: 7, roughness: 0.2 },
}

const vertexHead = 'varying vec3 mp;varying vec2 fu;varying vec3 mn;\n'
// `mp` is in feet. `fu` runs across and up each face, so shingles and boards follow every slope and wall.
const vertexBody = `#include <begin_vertex>
mp=position/.3048;mn=normal;
vec3 across=abs(normal.y)>.999?vec3(1.,0.,0.):normalize(cross(vec3(0.,1.,0.),normal));
vec3 up=abs(normal.y)>.999?vec3(0.,0.,1.):cross(normal,across);
fu=vec2(dot(mp,across),dot(mp,up));`
const fragmentHead = `varying vec3 mp;varying vec2 fu;varying vec3 mn;
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y);}
float fine(float size){return 1.-smoothstep(.25,.8,max(fwidth(fu.x),fwidth(fu.y))/size);}
`
const bodies = {
  1: `float row=floor(fu.y/.46);float rise=fract(fu.y/.46);float tab=fu.x/.92+.5*mod(row,2.)+.21*hash(vec2(row,3.));
float shade=hash(vec2(floor(tab),row));float k=fine(.46);
diffuseColor.rgb*=1.+k*(.34*shade-.2);
diffuseColor.rgb*=1.-k*.42*(1.-smoothstep(.0,.13,rise));
diffuseColor.rgb*=1.-k*.3*(1.-smoothstep(.0,.045,min(fract(tab),1.-fract(tab))));
diffuseColor.rgb*=.95+.1*noise(fu*.35);`,
  2: `diffuseColor.rgb*=.975+.045*noise(vec2(fu.x*.5,fu.y*9.))*fine(.12)+.02*noise(fu*.3);`,
  3: `vec2 q=abs(mn.y)>.9?mp.xz:fu;float board=floor(q.y/.42);float len=q.x/5.5+hash(vec2(board,7.));
float k=1.-smoothstep(.25,.8,fwidth(q.y)/.42);
diffuseColor.rgb*=1.+k*(.2*hash(vec2(board,floor(len)))-.1);
diffuseColor.rgb*=1.-k*.26*(1.-smoothstep(.0,.05,fract(q.y/.42)));
diffuseColor.rgb*=.95+.1*noise(vec2(q.x*1.1,q.y*16.))*k;`,
  4: `vec3 a=abs(mp);diffuseColor.rgb*=.91+.17*noise(vec2(fu.x*2.3+fu.y*.4,fu.y*11.+fu.x*.6))*fine(.14);`,
  5: `diffuseColor.rgb*=.93+.1*noise(fu*.7)+.05*noise(fu*7.)*fine(.18);`,
  6: `float puff=noise(fu*1.9)+.55*noise(fu*5.3+4.)+.3*noise(fu*13.)*fine(.12);diffuseColor.rgb*=.84+.19*puff;`,
  7: `float y=fract(max(mp.y,0.)/9.);diffuseColor.rgb*=.5+.5*y;
diffuseColor.rgb+=vec3(.09,.13,.16)*smoothstep(.38,.46,fract((mp.y-.18*mp.x+.14*mp.z)/8.))*(.35+.65*y);`,
}

export function modelMaterial(source, thermal) {
  const screen = source.name === 'Screen'
  const style = thermal ? undefined : finish[source.name]
  const material = new T.MeshStandardMaterial({
    name: source.name,
    side: T.DoubleSide,
    color: source.color.clone(),
    transparent: screen,
    depthWrite: !screen,
    opacity: screen ? source.opacity : 1,
    roughness: style?.roughness ?? 0.85,
    metalness: style?.kind === 7 ? 0.2 : 0.02,
  })
  if (thermal) {
    material.emissive.copy(source.color).multiplyScalar(0.2)
    material.color.multiplyScalar(0.83)
  }
  if (!style) return material
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = vertexHead + shader.vertexShader.replace('#include <begin_vertex>', vertexBody)
    shader.fragmentShader =
      fragmentHead +
      shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n{' + bodies[style.kind] + '}')
  }
  // Programs are shared per finish, not per material.
  material.customProgramCacheKey = () => 'finish-' + style.kind
  return material
}

export const insulationNames = new Set(['Batt', 'Blown', 'Cellulose', 'SprayFoam', 'RigidFoam', 'MineralWool'])
export const isFraming = (name) => name === 'Lumber' || name === 'Drywall' || insulationNames.has(name)
// Section cuts are drawn in the material's own color. Everything else reads as one solid cut.
export const cutColors = {
  Lumber: 0xb98446, Batt: 0xf08fa4, Blown: 0xf2bcc3, Cellulose: 0x9a9286, SprayFoam: 0xe6cf79, RigidFoam: 0x73b3d1,
  MineralWool: 0xa3925f, Concrete: 0x8f887c, Footing: 0x8f887c,
}
