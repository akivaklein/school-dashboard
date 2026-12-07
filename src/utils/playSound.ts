export default function playSound(type: 'positive' | 'negative' | 'redmark' | 'store' | 'chime') {
  try {
    const ctx = new (window.AudioContext || (window as any).webkitAudioContext)()
    if (type === 'chime') {
    // Loud, exciting attention bell: rising bell notes, then a big ringing chord
    const comp = ctx.createDynamicsCompressor(); comp.connect(ctx.destination)
    const master = ctx.createGain(); master.gain.value = 0.9; master.connect(comp)
    const bell = (f: number, t: number, d: number, v: number) => {
      const parts: number[][] = [[1, v], [2.76, v * 0.45], [5.4, v * 0.25]]
      parts.forEach(([m, vv]) => {
        const o = ctx.createOscillator(); const g = ctx.createGain()
        o.type = 'sine'; o.frequency.value = f * m; o.connect(g); g.connect(master)
        const s = ctx.currentTime + t
        g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(vv, s + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, s + d)
        o.start(s); o.stop(s + d + 0.05)
      })
    }
    ;[784, 988, 1175, 1568].forEach((f, i) => bell(f, i * 0.16, 1.2, 0.5))
    bell(1568, 0.75, 2.4, 0.6); bell(1175, 0.75, 2.4, 0.45); bell(784, 0.75, 2.4, 0.45); bell(392, 0.75, 2.4, 0.35)
    return
  }
    if (type === 'negative') {
      // Warning horn: two low blasts
      const t = ctx.currentTime
      const master = ctx.createGain(); master.gain.value = 0.6; master.connect(ctx.destination)
      for (const off of [0, 0.5]) {
        const hornGain = ctx.createGain()
        hornGain.gain.setValueAtTime(0.0001, t + off)
        hornGain.gain.exponentialRampToValueAtTime(0.7, t + off + 0.04)
        hornGain.gain.setValueAtTime(0.7, t + off + 0.3)
        hornGain.gain.exponentialRampToValueAtTime(0.0001, t + off + 0.42)
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900
        lp.connect(hornGain); hornGain.connect(master)
        for (const hz of [110, 165]) {
          const osc = ctx.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = hz
          osc.connect(lp); osc.start(t + off); osc.stop(t + off + 0.45)
        }
      }
      return
    }
    const o = ctx.createOscillator(); const g = ctx.createGain()
    o.connect(g); g.connect(ctx.destination)
    if (type === 'positive') {
      // Coin-collect sound (strong, ~0.45) so good marks are as noticeable as red ones
      const t0 = ctx.currentTime
      o.type = 'square'
      o.frequency.setValueAtTime(988, t0); o.frequency.setValueAtTime(1319, t0 + 0.09)
      g.gain.setValueAtTime(0.45, t0); g.gain.setValueAtTime(0.45, t0 + 0.09); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.6)
      o.start(); o.stop(t0 + 0.65)
      const o2 = ctx.createOscillator(); const g2 = ctx.createGain()
      o2.type = 'triangle'; o2.frequency.value = 1976; o2.connect(g2); g2.connect(ctx.destination)
      g2.gain.setValueAtTime(0.0001, t0); g2.gain.setValueAtTime(0.27, t0 + 0.09); g2.gain.exponentialRampToValueAtTime(0.001, t0 + 0.6)
      o2.start(t0 + 0.09); o2.stop(t0 + 0.65)
    } else if (type === 'redmark') {
      o.frequency.setValueAtTime(200, ctx.currentTime); o.frequency.setValueAtTime(150, ctx.currentTime + 0.2)
      g.gain.setValueAtTime(0.4, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.5)
      o.start(); o.stop(ctx.currentTime + 0.5)
    } else if (type === 'store') {
      o.frequency.setValueAtTime(600, ctx.currentTime); o.frequency.setValueAtTime(1000, ctx.currentTime + 0.2)
      g.gain.setValueAtTime(0.3, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.5)
      o.start(); o.stop(ctx.currentTime + 0.5)
    }
  } catch (e) {
    // swallow audio errors in unsupported environments
  }
}
