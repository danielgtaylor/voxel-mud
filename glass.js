// Reuse the launcher's unit quad and isometric camera. Only shade the
// footprint of the sculpture, after the landscape and its stand are drawn.
const vertex = `#version 300 es
layout(location=3) in vec2 corner;
uniform vec2 viewport;
uniform vec4 plot;
out vec2 uv;
void main() {
  uv = corner;
  gl_Position = vec4(2. * (plot.xy + corner * plot.zw) / viewport - 1., 0., 1.);
}`

const fragment = `#version 300 es
precision highp float;
precision highp int;
in vec2 uv;
out vec4 color;
uniform sampler2D landscape;
uniform vec4 plot;     // source rectangle in drawing-buffer pixels
uniform vec4 surface;  // stand center, projected cell size, hover
uniform vec3 time;     // transport, fractional analysis frame, kick
uniform vec4 energy[72];

const vec3 cyan = vec3(.04,.78,1.);
const vec3 violet = vec3(.59,.21,1.);
const vec3 colors[7] = vec3[7](
  vec3(1.,.028,.31),vec3(1.,.275,.022),vec3(1.,.83,.015),
  vec3(.12,1.,.31),vec3(.005,.88,1.),vec3(.10,.27,1.),vec3(.68,.055,1.)
);
float sq(float x){return x*x;}
float halo(float x,float r){return 1./(1.+sq(x/r));}
float star(vec2 p) {
  return halo(length(p),.026)+
         .6*halo(length(p*vec2(1.,12.)),.095)+
         .6*halo(length(p*vec2(12.,1.)),.081);
}

// Each tier is a rectangular glass block. Keep the outer two intersections
// so light can pass through the stack without an opaque seam at each step.
const float tip = .68, foot = -.53, depth = .26;
const int tiers = 12;
const float tread = .053, height = (tip-foot)/float(tiers);

vec3 crystal(vec3 bg,vec2 p,vec3 east,vec3 up,vec3 eye,float t,float glow,out float edge) {
  vec3 origin=east*p.x + up*p.y;
  vec3 inv=1./eye;
  vec2 span=vec2(10.,-10.);
  vec3 n=vec3(0.);
  float width=0., roof=0., farWidth=0.;
  for(int i=0;i<tiers;i++){
    float halfWidth=float(tiers-i)*tread;
    float level=foot+float(i)*height;
    vec3 a=(vec3(-halfWidth,level,-depth)-origin)*inv;
    vec3 b=(vec3(halfWidth,level+height,depth)-origin)*inv;
    float entry=max(a.x,max(a.y,a.z)), exitT=min(b.x,min(b.y,b.z));
    if(entry>exitT) continue;
    if(exitT>span.y){
      span.y=exitT;
      width=halfWidth;
      roof=level+height;
      n=exitT==b.z ? vec3(0.,0.,1.) : (exitT==b.x ? vec3(1.,0.,0.) : vec3(0.,1.,0.));
    }
    if(entry<span.x){span.x=entry;farWidth=halfWidth;}
  }
  edge=0.;
  if(span.y<=span.x) return bg;
  vec3 face=origin+eye*span.y, back=origin+eye*span.x;
  vec3 tint=mix(cyan,violet,smoothstep(-.38,.4,face.x));
  vec3 ray=refract(-eye,n,1./1.48);
  vec2 bend=vec2(dot(ray,east),dot(ray,up))*(span.y-span.x)*surface.z/plot.zw;
  // Dispersion at the facet boundary samples the live terrain below the glass.
  vec3 bed=texture(landscape,uv+bend).rgb;
  bed.r=texture(landscape,uv+bend*1.12).r;
  bed.b=texture(landscape,uv+bend*.87).b;
  float fresnel=pow(1.-clamp(dot(eye,n),0.,1.),3.);
  float inner=min(farWidth-abs(back.x),back.y-foot);
  float end=depth-abs(face.z);
  float wall=width-abs(face.x);
  float cap=roof-face.y;
  float outer=min(wall,min(face.y-foot,cap+max(0.,wall-tread)));
  if(n.x>.5) outer=min(end,min(cap,height-cap));
  if(n.y>.5) outer=min(end,wall);
  float seam=halo(cap,.005)*.14;
  if(n.y>.5) seam=.23;
  float facet=face.x-.48*face.y+.09*sin(t*1.8)-.12*n.x;
  float gleam=halo(facet+.22,.038)+.38*halo(facet+.135,.009)+.56*halo(facet-.31,.044);
  vec3 col=bed*vec3(.53,.6,.87) + vec3(.018,.034,.19);
  col+=tint*(.034+.17*abs(n.x)+.37*fresnel+.19*gleam+seam);
  col+=vec3(.56,.79,1.)*(gleam*.32+.15*halo(face.y-foot,.075));
  col+=mix(violet,cyan,.52-.48*sign(back.x))*halo(inner,.038)*(.33+.23*glow);
  col+=tint*(.25*halo(outer,.085)+.57*halo(outer,.022));
  edge=halo(outer,.008)*(.83-.66*n.x-.23*n.y);
  return col+edge*vec3(.85,.95,1.);
}

// Shared transport for the white trace and the seven spectral traces.
// Each sample of the sound moves from left to right across the central plane.
void traces(inout vec3 col,vec2 p,float t,float scale) {
  float x=p.x;
  if(x< -1.34 || x>1.57) return;
  float travel=clamp((x+1.32)*7.55+1.-time.y,0.,22.99);
  int i=3*int(travel);
  vec4 lo=mix(energy[i],energy[i+3],fract(travel));
  vec4 hi=mix(energy[i+1],energy[i+4],fract(travel));
  vec4 note=mix(energy[i+2],energy[i+5],fract(travel));
  float key=note.z;
  vec3 accent=colors[int(round(note.w*6.))];
  float bass=lo.x, hit=hi.w;
  float body=dot(lo,vec4(.28,.18,.27,.27));
  float air=dot(hi.xyz,vec3(.33));
  float phase=note.x-(x+.3)*(7.2+note.y*10.5);
  float wave=sin(phase)+.34*air*sin(phase*2.+.6)+.2*lo.z*sin(phase*3.);
  float strength=.067+.10*body+.048*hit+.086*key;
  float crest=wave*strength;
  float pixel=1./scale;
  float envelope=smoothstep(-1.32,-1.04,x)*(1.-smoothstep(-.65,-.29,x));
  float y=p.y-.052*crest;
  float line=y-crest*envelope;
  float normal=max(1.,length(vec2(dFdx(line),dFdy(line)))*scale*.80);
  if(x<-.12) {
    float d=abs(line)/mix(1.,normal,.6);
    float core=.016+.009*body+.006*hit;
    float aa=pixel;
    col+=(.52*mix(vec3(.34,.52,1.),accent,key)*halo(d,.072+.025*key)+vec3(.95,1.,1.)*
           (1.-smoothstep(core-aa,core+aa,d))) * smoothstep(-1.34,-1.18,x);
  }
  float focus=length(vec2(x+.145,y));
  col+=mix(vec3(.89,.94,1.),accent,.56*key)*halo(focus,.049+hit*.031+key*.074);
  if(x<-.16) return;
  float a=(x+.16)/1.61;
  float fan=a*(.38+.23*bass+.15*hit+.16*air+.078*sin(.93*t)+.13*key);
  float drift=a*(.125+.094*body+.13*sin(t*3.5-x*4.5)+crest*.6
                +.13*sin(t*1.64)+key*(.5-note.w)*.39);
  float end=1.18+.07*body+.09*hit+.06*surface.w;
  vec3 light=vec3(0.);
  float cover=0.;
  for(int b=0;b<7;b++) {
    float k=float(b), u=1.-k/3.;
    float power=b<4 ? lo[b] : hi[b-4];
    float stream=sin(8.6*x-t*9.+k*.76);
    float solo=key*max(0.,1.-abs(k-note.w*6.)*.8);
    float center=drift+u*fan + a*a*(stream*(.035+.13*power)+u*.126*power);
    center+=solo*.086*sin(17.*x-t*16.);
    // Compress the tallest peaks gently before they run into the label.
    center*=inversesqrt(1.+.44*sq(center));
    float l=end+.17*power+.038*stream;
    float tail=1.-smoothstep(l-.3,l,x);
    float width=.008+a*(.024+.062*power+.024*hit+.048*solo);
    float d=abs(y-center);
    float z=1.-smoothstep(width-pixel,width+pixel,d);
    float lightwave=(.66+.47*power+.24*hit+.12*stream)*(1.-.49*key)+solo;
    vec3 hue=colors[b];
    light+=hue*(z*lightwave + halo(d,width*1.65)*.34)*tail;
    light+=vec3(.32,.28,.27)*halo(d,width*.32)*tail*power;
    cover=max(cover,z*tail);
    // A little trail of luminous voxel chips at the tips.
    float chip=fract(1.34*t+.391*k);
    vec2 delta=vec2(x-l+.19-.24*chip,y-center-.04*sin(k+chip*6.));
    float r=max(abs(delta.x),abs(delta.y));
    float size=(.021+.04*power)*(1.-.68*chip);
    light+=hue*(1.-smoothstep(size-pixel,size+pixel,r))*(1.-chip)*1.32;
  }
  col=col*(1.-.82*cover)+light;
}

void main(){
  vec3 col=texture(landscape,uv).rgb;
  // A key strike or focus brings the quiet idle animation up to full strength.
  float activeLight=max(surface.w,smoothstep(.02,.5,energy[2].z));
  float t=time.x, beat=time.z*mix(.32,1.,activeLight);
  float scale=surface.z*(.865+.068*beat+.039*surface.w);
  vec2 p=(gl_FragCoord.xy-surface.xy)/scale-vec2(-.065,.645+.052*beat);
  // Orthographic projection with the same elevation as the voxel terrain.
  float yaw=.32+.052*sin(1.7*t)+.066*surface.w;
  float c=cos(yaw),s=sin(yaw),tilt=.54,rise=sqrt(1.-tilt*tilt);
  vec3 east=vec3(c,0.,-s),up=vec3(-s*tilt,rise,-c*tilt),eye=vec3(s*rise,tilt,c*rise);
  vec3 scene=col;
  float edge=0.;
  if(abs(p.x)<.87) {
    float pool=length((p+vec2(0.,.50))*vec2(1.,2.2));
    col+=mix(cyan,violet,smoothstep(-.5,.55,p.x))*halo(pool,.35)*(.32+.44*beat)*(1.-smoothstep(.53,.86,pool));
    col=crystal(col,p,east,up,eye,t,beat,edge);
  }
  // The beam crosses halfway between the two ends of the prism (z = 0).
  vec2 center=vec2(p.x/c,(p.y+s*tilt*p.x/c)/rise);
  vec3 unlit=col;
  traces(col,center,t,scale);
  col=mix(unlit,col,mix(.56,1.,activeLight));
  col+=edge*vec3(.30,.47,.58);
  vec2 apex=vec2(-depth*s,tip*rise-depth*c*tilt);
  col+=star(floor((p-apex)*42.+.5)/42.)*vec3(.87,.98,1.)*(.65+.68*beat);
  col+=star(p-vec2(-.35*c,.35*s*tilt))*vec3(.69,.82,1.)*(.27+.34*beat);
  vec2 fade=smoothstep(vec2(0.),vec2(.045),min(uv,1.-uv));
  color=vec4(mix(scene,col,fade.x*fade.y),1.);
}`

export function glass(gl, mud, stand, compile) {
  const score = mud.objects.score
  const program = compile(gl, vertex, fragment)
  const location = name => gl.getUniformLocation(program, name)
  const plot = location('plot'), surface = location('surface')
  const time = location('time'), energy = location('energy[0]')
  const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight
  const unit = stand.size * h / mud.height
  const width = Math.min(w, Math.ceil(unit*3.18)), height = Math.min(h, Math.ceil(unit*2.34))
  const tx = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, tx)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.useProgram(program)
  gl.uniform2f(location('viewport'), w, h)
  return {
    draw() {
      const x = stand.x*w/mud.width
      const y = h - (stand.y - stand.lift*mud.rise)*h/mud.height
      const left = Math.max(0, Math.min(w-width, Math.round(x-width/2)))
      const bottom = Math.max(0, Math.min(h-height, Math.round(y+.54*unit-height/2)))
      gl.bindTexture(gl.TEXTURE_2D, tx)
      gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, left, bottom, width, height)
      gl.useProgram(program)
      gl.uniform4f(plot,left,bottom,width,height)
      gl.uniform4f(surface,x,y,unit,stand.hover || 0)
      gl.uniform3f(time,score.time,score.fraction,score.bounce)
      gl.uniform4fv(energy,score.history)
      gl.disable(gl.DEPTH_TEST)
      gl.drawArrays(gl.TRIANGLES,0,6)
      gl.enable(gl.DEPTH_TEST)
    },
    dispose() {
      gl.deleteTexture(tx)
      gl.deleteProgram(program)
    }
  }
}
