/* The teacher's shortcuts replay valid choices without touching normal saves. */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TorottHidDebug = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const routes = {
    R1: ['B', 'B', 'A', 'A', 'A', 'A'],
    R2: ['C', 'C', 'B', 'B', 'B', 'B'],
    R3: ['D', 'B', 'A', 'C', 'C', 'C'],
    R4: ['B', 'C', 'C', 'D', 'C', 'D'],
    R5: ['A', 'A', 'D', 'B', 'D', 'E']
  };
  const endings = Object.keys(routes);
  const targets = Object.freeze(['start', '0', '1', '2', '3', '4', '5', '6', ...endings, 'reflection']);

  function create({ engine, story, initialTarget, initialEnding }) {
    const step = (state, type, value) => engine.transition(state, { type, value }, story);
    const start = engine.createState();
    const intro = step(start, 'START');
    const firstChoice = step(intro, 'NEXT');
    const snapshots = new Map([['start', start], ['0', intro]]);
    for (const id of endings) {
      let state = firstChoice;
      for (const choice of routes[id]) {
        if (id === 'R1') snapshots.set(String(state.scene), state);
        state = step(step(state, 'SELECT', choice), 'NEXT');
      }
      if (state.view !== 'ending' || engine.ending(state) !== id) {
        throw new Error('Érvénytelen fejlesztői útvonal: ' + id);
      }
      snapshots.set(id, state);
    }

    let position = Math.max(0, targets.indexOf(initialTarget));
    let ending = endings.includes(initialTarget) ? initialTarget :
      endings.includes(initialEnding) ? initialEnding : 'R1';
    function jump(id) {
      const next = targets.indexOf(id);
      if (next < 0 || next === position) return false;
      position = next;
      if (endings.includes(id)) ending = id;
      return true;
    }

    return Object.freeze({
      targets,
      get target() { return targets[position]; },
      get current() {
        const target = targets[position];
        if (target === 'reflection') return step(snapshots.get(ending), 'OPEN_REFLECTION_FEEDBACK');
        return engine.normalize(snapshots.get(target), story);
      },
      get canBack() { return position > 0; },
      get canForward() { return position < targets.length - 1; },
      jump,
      move(delta) {
        const target = targets[position];
        if (delta === -1) {
          if (target === 'reflection') return jump(ending);
          if (endings.includes(target)) return jump('6');
          return jump(targets[position - 1]);
        }
        if (delta === 1) {
          if (target === '6') return jump(ending);
          if (endings.includes(target)) return jump('reflection');
          return jump(targets[position + 1]);
        }
        return false;
      }
    });
  }
  return Object.freeze({ create });
});
