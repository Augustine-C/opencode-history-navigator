function markerStyle(distance, strength) {
  const ratio = Math.min(Math.abs(distance) / 4, 1)
  const intensity = ((1 + Math.cos(Math.PI * ratio)) / 2) * strength
  return { width: 8 + 20 * intensity, opacity: 0.35 + 0.65 * intensity }
}

function createAnimation(ctx, app) {
  const changed = ctx.CreateSignal()
  const state = { offset: 0, strength: 0 }
  let target = 0
  let strength = 0
  let frame

  function reset() {
    frame?.cancel()
    frame = undefined
    state.offset = target
    state.strength = strength
    changed.Fire()
  }

  function move(offset) {
    if (offset !== undefined) target = offset
    strength = offset === undefined ? 0 : 1
    if (!state.strength) state.offset = target
    if (app.ReducedMotion()) return reset()
    if (frame || (state.offset === target && state.strength === strength)) return
    frame = task.spawn(async () => {
      while (true) {
        const dt = await task.wait()
        // Exponential easing measured in seconds. A changing pointer retargets this same loop.
        const factor = 1 - Math.exp((-4 * dt) / (strength ? 0.08 : 0.18))
        state.offset += (target - state.offset) * factor
        state.strength += (strength - state.strength) * factor
        if (Math.abs(target - state.offset) < 0.005 && Math.abs(strength - state.strength) < 0.01) {
          state.offset = target
          state.strength = strength
          frame = undefined
          changed.Fire()
          return
        }
        changed.Fire()
      }
    })
  }

  return {
    state,
    changed,
    move,
    stop() {
      strength = 0
      reset()
    },
  }
}

module.exports = { createAnimation, markerStyle }
