"use client";

import { useEffect, useRef } from "react";

const FS = `precision highp float;
uniform sampler2D night;uniform sampler2D day;uniform float t;uniform vec2 res;
void main(){
  vec2 q=(gl_FragCoord.xy-0.5*res)/(0.4*min(res.x,res.y));
  float d=length(q);vec3 col=vec3(0.);float a=0.;
  if(d<1.){
    vec3 n=vec3(q,sqrt(1.-d*d));float c=cos(0.38);float s=sin(0.38);
    vec3 m=vec3(n.x,c*n.y-s*n.z,s*n.y+c*n.z);
    float lon=atan(m.x,m.z)+t*0.045;float lat=asin(clamp(m.y,-1.,1.));
    vec2 uv=vec2(lon/6.2831853+0.5,0.5-lat/3.1415926);
    vec3 dc=texture2D(day,uv).rgb;vec3 nc=texture2D(night,uv).rgb;
    vec3 lights=nc*vec3(1.08,0.95,0.78)*1.55+pow(nc,vec3(2.2))*vec3(1.,0.85,0.6)*1.6;
    col=(lights+dc*0.035)*(0.55+0.45*n.z);
    a=smoothstep(1.,0.994,d);col*=a;
  }
  gl_FragColor=vec4(col,a);
}`;
const VS = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";

/** The slowly turning Earth at night behind the whole app. Set localStorage "rapport.motion" to "off" to freeze it. */
export function SpaceBackground() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = ref.current;
    const gl = cv?.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: true });
    if (!cv || !gl) return;
    const still =
      window.matchMedia("(prefers-reduced-motion: reduce)").matches || localStorage.getItem("rapport.motion") === "off";
    const sh = (type: number, src: string) => {
      const o = gl.createShader(type)!;
      gl.shaderSource(o, src);
      gl.compileShader(o);
      return o;
    };
    const pr = gl.createProgram()!;
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(pr);
    gl.useProgram(pr);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, "p");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    let dead = false;
    let raf = 0;
    let last = 0;
    const t0 = performance.now();
    const uT = gl.getUniformLocation(pr, "t");
    const uR = gl.getUniformLocation(pr, "res");
    const draw = (now: number) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(cv.clientWidth * dpr);
      const h = Math.round(cv.clientHeight * dpr);
      if (!w || !h) return;
      if (cv.width !== w || cv.height !== h) {
        cv.width = w;
        cv.height = h;
      }
      gl.viewport(0, 0, w, h);
      gl.uniform1f(uT, (now - t0) / 1000 + 40);
      gl.uniform2f(uR, w, h);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    const frame = (now: number) => {
      if (dead) return;
      // About 30 frames a second, and nothing while the window is hidden, to keep the fan quiet.
      if (!document.hidden && now - last > 33) {
        last = now;
        draw(now);
      }
      raf = requestAnimationFrame(frame);
    };
    let loaded = 0;
    const tex = (unit: number, url: string, name: string) => {
      const tx = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tx);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.uniform1i(gl.getUniformLocation(pr, name), unit);
      const im = new Image();
      im.onload = () => {
        if (dead) return;
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, tx);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);
        if (++loaded === 2 && still) draw(performance.now());
      };
      im.src = url;
    };
    tex(0, "/space/earth-night.jpg", "night");
    tex(1, "/space/earth-day.jpg", "day");
    if (!still) raf = requestAnimationFrame(frame);
    const onResize = () => still && loaded === 2 && draw(performance.now());
    window.addEventListener("resize", onResize);
    return () => {
      dead = true;
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-black">
      <div className="absolute inset-0 bg-[url(/space/stars.jpg)] bg-cover bg-center opacity-30" />
      <canvas ref={ref} className="absolute right-[-22vw] top-[18vh] h-[110vh] w-[110vh] max-w-none" />
    </div>
  );
}
