function markerStyle(distance, strength) {
  const ratio = Math.min(Math.abs(distance) / 4, 1)
  const intensity = ((1 + Math.cos(Math.PI * ratio)) / 2) * strength
  return { width: 8 + 20 * intensity, opacity: 0.35 + 0.65 * intensity }
}

function createAnimation(ctx, app) {
  const changed = ctx.CreateSignal()
  const state = { position: 0, strength: 0 }
  let target = 0
  let strength = 0
  let frame

  function reset() {
    frame?.cancel()
    frame = undefined
    state.position = target
    state.strength = strength
    changed.Fire()
  }

  function move(position) {
    if (position !== undefined) target = position
    strength = position === undefined ? 0 : 1
    if (!state.strength) state.position = target
    if (app.ReducedMotion()) return reset()
    if (frame || (state.position === target && state.strength === strength)) return
    frame = task.spawn(async () => {
      while (true) {
        const dt = await task.wait()
        // Exponential easing measured in seconds. A changing pointer retargets this same loop.
        const factor = 1 - Math.exp((-4 * dt) / (strength ? 0.08 : 0.18))
        state.position += (target - state.position) * factor
        state.strength += (strength - state.strength) * factor
        if (Math.abs(target - state.position) < 0.005 && Math.abs(strength - state.strength) < 0.01) {
          state.position = target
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
