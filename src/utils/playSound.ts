export default function playSound(type: 'positive' | 'negative' | 'redmark' | 'store') {
  try {
    const ctx = new (window.AudioContext || (window as any).webkitAudioContext)()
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
      o.frequency.setValueAtTime(520, ctx.currentTime); o.frequency.setValueAtTime(800, ctx.currentTime + 0.2)
      g.gain.setValueAtTime(0.3, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4)
      o.start(); o.stop(ctx.currentTime + 0.4)
    } else if (type === 'negative') {
      o.frequency.setValueAtTime(300, ctx.currentTime); o.frequency.setValueAtTime(200, ctx.currentTime + 0.15)
      g.gain.setValueAtTime(0.3, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3)
      o.start(); o.stop(ctx.currentTime + 0.3)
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
