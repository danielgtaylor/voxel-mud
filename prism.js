// The visual score follows the same beat and notes as the voxel keyboard.
// No audio input, playback or AudioContext is required. Each frame holds
// seven bands, a beat envelope, the oscillator phase and the current note.
const fps = 60
const frames = 24
const stride = 12
const fract = n => n - Math.floor(n)
const bell = x => Math.exp(-x*x)

export function signal(melody) {
  const history = new Float32Array(frames * stride)
  let frame = 0, tick = -frames, beat = 0, phase = 0, pitch = .5, lift = 0
  let accent = 0, accentPitch = .5

  function strike(x, key) {
    accentPitch = key < 0 ? x : key / 11
    accent = 1
  }

  function sample(clock, held) {
    history.copyWithin(stride, 0)
    const i = Math.floor(clock)
    const age = fract(clock)
    const note = melody[(i % melody.length + melody.length) % melody.length] / 11
    const key = Math.max(accent, held >= 0 ? .57 : 0)
    const target = note + (accentPitch-note)*Math.min(1,2*key)
    pitch += (target-pitch)*(key>.7 ? .5 : .19)
    phase += (10+pitch*10+4*key)/fps
    // Bass drum, offbeat clap, eighth notes and a slowly changing chord.
    const kick = Math.exp(-6.3*age)*(i%2 ? .68 : 1)
    const clap = i%2 ? Math.exp(-4.6*age) : 0
    const hat = Math.exp(-5*fract(2*clock))
    const pulse = Math.max(kick, clap*.62, accent)
    const pluck = (.82+.18*Math.sin(1.43*clock))*Math.exp(-2.8*age)
    for (let b=0; b<7; b++) {
      const pad = .29+.18*Math.cos(.94*clock+.98*b)+.08*Math.sin(2.3*clock-.7*b)
      const drum = b<2 ? kick : b<5 ? clap : hat*.72
      const lead = pluck*bell((b-6*note)*.78)
      const solo = key*bell((b-6*accentPitch)*.86)
      const value = Math.min(1.6, (pad+.55*drum+lead)*(1-.56*key)+1.6*solo)
      const prev = history[b+stride]
      history[b] = prev+(value-prev)*(value>prev ? .55 : .24)
    }
    history[7] = pulse
    history[8] = phase
    history[9] = pitch
    history[10] = key
    history[11] = accentPitch
    lift += (pulse-lift)*(pulse>lift ? .57 : .19)
    accent *= .943
  }

  function advance(dt, keyboard = {}) {
    const start = frame
    frame += dt * fps
    const next = keyboard.beat || 0
    // Interpolate the keyboard beat at each sample. On startup, fill the
    // history with the preceding idle beats so the whole beam is visible.
    while (tick < Math.floor(frame)) {
      tick++
      const clock = frame > start
        ? beat + (next - beat) * (tick - start) / (frame - start)
        : next + 2 * (tick - frame) / fps
      sample(clock, keyboard.key)
    }
    beat = next
  }
  advance(0)
  return {
    history, advance, strike,
    get time() { return frame / fps },
    get bounce() { return lift },
    get fraction() { return frame - tick },
  }
}

// Same box coordinates and lighting as the VoxelMud keyboard and paint tray.
const spectrum = [0xff1677, 0xff602b, 0xffba10, 0xd5ff0f, 0x1af6a1, 0x0ae3ff, 0x2468ff]

export function prism(box, score) {
  // Beveled voxel stand with a moving seven-band meter along the front.
  for (let j=-5; j<=5; j++) {
    const w=Math.abs(j)===5 ? .94 : 1.14
    box(.019,j*.10+.02,0,w,.10,.018,0x331423)
    box(0,j*.10,.018,w,.10,.067,0x281455)
    box(0,j*.10,.085,w,.10,.044,0x6246c1)
    box(0,j*.10,.129,w-.045,.10,.02,0x181045)
  }
  const leds=[]
  for (let i=0;i<7;i++) {
    leds.push(box(-.39+.127*i,.47,.145,.102,.094,.034,spectrum[i],.10))
    box(.56,.38-.127*i,.055,.044,.096,.051,spectrum[6-i],.16)
  }
  return (data,p,t,hover,size) => {
    for(let i=0;i<leds.length;i++) {
      const a=p+leds[i]
      // Match the travel time from the incoming wave to the front meter.
      const level = score.history[7 * stride + i]
      const height=level*.09*size
      data[a+2] += height
      data[a+3] += height
      data[a+10] += height
      data[a+11]+=level*.76
    }
  }
}
